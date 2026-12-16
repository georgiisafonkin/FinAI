import hashlib
from collections.abc import Callable
from typing import BinaryIO

from anyio import CapacityLimiter, to_thread
from minio import Minio, S3Error
from urllib3 import PoolManager, Retry, Timeout

from src.core.config import Settings
from src.shared.errors import StorageError


class ObjectStore:
    def __init__(self, settings: Settings) -> None:
        self.bucket = settings.minio_bucket
        self.workers = CapacityLimiter(3)
        self.pool = PoolManager(
            maxsize=3,
            block=True,
            timeout=Timeout(connect=5, read=30),
            retries=Retry(total=2, backoff_factor=0.5, allowed_methods={"GET", "HEAD", "DELETE"}),
        )
        self.client = Minio(
            settings.minio_endpoint,
            access_key=settings.minio_access_key.get_secret_value(),
            secret_key=settings.minio_secret_key.get_secret_value(),
            secure=settings.minio_secure,
            http_client=self.pool,
        )

    async def _run(self, action: Callable[[], object]) -> None:
        try:
            await to_thread.run_sync(action, limiter=self.workers)
        except StorageError:
            raise
        except Exception:
            raise StorageError() from None

    async def provision(self) -> None:
        def prepare() -> None:
            if not self.client.bucket_exists(self.bucket):
                self.client.make_bucket(self.bucket)
            if self.client.get_bucket_versioning(self.bucket).status:
                raise StorageError("bucket_versioning_enabled")
            try:
                policy = self.client.get_bucket_policy(self.bucket)
            except S3Error as exc:
                if exc.code != "NoSuchBucketPolicy":
                    raise
            else:
                if policy:
                    raise StorageError("bucket_policy_present")

        await self._run(prepare)

    async def put(self, key: str, file: BinaryIO, size: int) -> None:
        await self._run(
            lambda: self.client.put_object(
                self.bucket, key, file, size, content_type="application/pdf", num_parallel_uploads=1
            )
        )

    async def fetch(self, key: str, file: BinaryIO, expected: int, sha256: str) -> None:
        def download() -> None:
            digest = hashlib.sha256()
            response = self.client.get_object(self.bucket, key)
            try:
                for block in response.stream(65536):
                    if file.tell() + len(block) > expected:
                        raise StorageError("size_mismatch")
                    digest.update(block)
                    file.write(block)
                if file.tell() != expected:
                    raise StorageError("size_mismatch")
                if digest.hexdigest() != sha256:
                    raise StorageError("checksum_mismatch")
                file.seek(0)
            finally:
                response.close()
                response.release_conn()

        await self._run(download)

    async def remove(self, key: str) -> None:
        await self._run(lambda: self.client.remove_object(self.bucket, key))

    def close(self) -> None:
        self.pool.clear()
