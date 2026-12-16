import logging


def configure_logging(level: str) -> None:
    logging.basicConfig(format="%(asctime)s %(levelname)s %(name)s %(message)s")
    logging.getLogger("src").setLevel(level)
    # Third-party exceptions and request logs can include payloads and credentials.
    for name in (
        "httpx",
        "httpcore",
        "gigachat",
        "google",
        "langchain",
        "langchain_core",
        "langsmith",
        "langchain_google_genai",
        "langgraph",
        "urllib3",
        "pdfminer",
        "python_multipart",
        "sqlalchemy",
        "uvicorn.access",
    ):
        logger = logging.getLogger(name)
        logger.handlers = [logging.NullHandler()]
        logger.propagate = False
