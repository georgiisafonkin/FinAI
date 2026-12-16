export class RequestError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}
export class Unavailable extends Error {}
export class DuplicateDocument extends Error {
  constructor(
    message: string,
    readonly id: string,
  ) {
    super(message);
  }
}
