import { Prisma } from "../database/generated/client";
import { UserError } from "../errors";

/** For every status, the statuses that may follow it. */
export type Flow<S extends string> = Partial<Record<S, readonly S[]>>;

/** Throws unless the flow allows this move. */
export function assertMove<S extends string>(flow: Flow<S>, from: S, to: S, what: string): void {
  const words = (s: string) => s.toLowerCase().replace(/_/g, " ");
  if (!flow[from]?.includes(to)) throw new UserError(`This ${what} can’t move from ${words(from)} to ${words(to)}.`);
}

/** Changes name the old status, so when two people act at once only the first one changes something. */
export function assertChanged({ count }: { count: number }): void {
  if (!count) throw new UserError("Someone else just changed this. Reload the page and try again.");
}

/** Whether saving failed because a value that must be unique is taken. */
export const isDuplicate = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
