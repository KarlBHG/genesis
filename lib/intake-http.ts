import { NextResponse } from "next/server";

import {
  INTAKE_QUEUE_HIDDEN,
  intakePersistDeniedMessage,
} from "@/lib/intake-access";
import { isQueueStoreError } from "@/lib/queue-store";

export function intakeQueueHiddenResponse(
  extra?: Record<string, unknown>,
): NextResponse {
  return NextResponse.json({ ...INTAKE_QUEUE_HIDDEN, ...extra });
}

export function intakePersistForbiddenResponse(extra?: string): NextResponse {
  return NextResponse.json(
    { ok: false, errors: [intakePersistDeniedMessage(extra)] },
    { status: 403 },
  );
}

export function intakeQueueStoreFailureResponse(
  error: unknown,
): NextResponse | null {
  if (!isQueueStoreError(error)) return null;
  return NextResponse.json({ ok: false, errors: [error.message] }, { status: 503 });
}
