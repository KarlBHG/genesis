import fs from "fs";
import path from "path";

/**
 * File queues (`data/*-queue.json`, `data/quoted-names.json`) need a writable
 * local `data/` directory. They do not persist on serverless or read-only hosts.
 */
export class QueueStoreError extends Error {
  readonly code = "QUEUE_STORE_UNWRITABLE";

  constructor(file: string, cause?: unknown) {
    const relative = path.isAbsolute(file)
      ? path.relative(process.cwd(), file) || file
      : file;
    const reason =
      cause instanceof Error
        ? cause.message
        : cause == null
          ? "unknown error"
          : String(cause);
    super(
      `Cannot write ${relative}. File-based queues need a writable local data/ directory; they do not persist on serverless or read-only hosts. (${reason})`,
    );
    this.name = "QueueStoreError";
    if (cause !== undefined) {
      this.cause = cause;
    }
  }
}

export function isQueueStoreError(error: unknown): error is QueueStoreError {
  return error instanceof QueueStoreError;
}

export function writeQueueJson(file: string, data: unknown): void {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`);
    fs.renameSync(tmp, file);
  } catch (error) {
    if (isQueueStoreError(error)) throw error;
    throw new QueueStoreError(file, error);
  }
}
