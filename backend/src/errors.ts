/** A problem the person can fix. Its message, and the messages per form field, are shown to them. */
export class UserError extends Error {
  constructor(
    message: string,
    readonly fieldErrors?: Record<string, string>,
  ) {
    super(message);
  }
}
