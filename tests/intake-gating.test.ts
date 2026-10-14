import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  GET as getIntake,
  POST as postIntake,
} from "@/app/api/intake/route";
import { GET as getQuotedNames, POST as postQuotedNames } from "@/app/api/intake/quoted-names/route";
import { GET as getOpnir, POST as postOpnir } from "@/app/api/intake/opnir/route";
import {
  INTAKE_QUEUE_HIDDEN,
  intakePersistAllowed,
  intakePersistDeniedMessage,
  intakePersistEnabled,
  intakeRequestAuthorized,
} from "@/lib/intake-access";
import { QueueStoreError, writeQueueJson } from "@/lib/queue-store";

const ROOT = process.cwd();

afterEach(() => {
  vi.unstubAllEnvs();
});

function gateRequest(
  host: string,
  extra: Record<string, string> = {},
): { headers: Headers } {
  return {
    headers: new Headers({ host, ...extra }),
  };
}

function jsonRequest(
  url: string,
  body: unknown,
  headers: Record<string, string> = {},
): Request {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

const validProposal = {
  from: "financial-supervisory-authority",
  to: "lsr",
  type: "regulates",
  asOf: "consolidated statute",
  source: "https://www.althingi.is/lagas/nuna/1997129.html",
  quotation:
    "Article 44 of the consolidated Act No. 129/1997 says Fjármálaeftirlitið supervises that pension funds, and custodians of pension savings, operate in line with the act.",
};

const validQuotedName = {
  printedName: "Nowhere ehf.",
  source: "https://opnirreikningar.is/",
  quotation:
    "Nowhere ehf. is printed as a vendor on an official invoice row that names no catalog slug.",
  asOf: "2026-01-30",
  suggestedType: "pays",
};

describe("intake persist gate", () => {
  it("stays off unless INTAKE_PERSIST is set, including in development", () => {
    expect(intakePersistEnabled({})).toBe(false);
    expect(intakePersistEnabled({ NODE_ENV: "development" })).toBe(false);
    expect(intakePersistEnabled({ NODE_ENV: "production" })).toBe(false);
    expect(intakePersistEnabled({ INTAKE_PERSIST: "1" })).toBe(true);
    expect(intakePersistEnabled({ INTAKE_PERSIST: "true" })).toBe(true);
    expect(intakePersistEnabled({ INTAKE_PERSIST: "yes" })).toBe(true);
    expect(intakePersistEnabled({ INTAKE_PERSIST: "0" })).toBe(false);
    expect(intakePersistAllowed({ INTAKE_PERSIST: "1" })).toBe(false);
  });

  it("allows loopback only after the opt-in flag, and ignores spoofed forwarded IPs", () => {
    const env = { INTAKE_PERSIST: "1" };
    expect(intakePersistAllowed(env, gateRequest("127.0.0.1:38471"))).toBe(true);
    expect(intakePersistAllowed(env, gateRequest("localhost"))).toBe(true);
    expect(intakePersistAllowed(env, gateRequest("[::1]:38471"))).toBe(true);
    expect(
      intakePersistAllowed(env, gateRequest("192.168.1.20:38471")),
    ).toBe(false);
    expect(
      intakePersistAllowed(
        env,
        gateRequest("192.168.1.20:38471", { "x-forwarded-for": "127.0.0.1" }),
      ),
    ).toBe(false);
    expect(
      intakePersistAllowed(
        env,
        gateRequest("127.0.0.1", { "x-forwarded-for": "8.8.8.8" }),
      ),
    ).toBe(false);
  });

  it("allows a matching token from a non-loopback host", () => {
    const env = { INTAKE_PERSIST: "1", INTAKE_TOKEN: "secret-token" };
    const lan = "example.invalid:443";
    expect(intakePersistAllowed(env, gateRequest(lan))).toBe(false);
    expect(
      intakePersistAllowed(
        env,
        gateRequest(lan, { authorization: "Bearer secret-token" }),
      ),
    ).toBe(true);
    expect(
      intakePersistAllowed(
        env,
        gateRequest(lan, { "x-intake-token": "secret-token" }),
      ),
    ).toBe(true);
    expect(
      intakePersistAllowed(
        env,
        gateRequest(lan, { authorization: "Bearer other-token" }),
      ),
    ).toBe(false);
    expect(
      intakeRequestAuthorized(gateRequest("127.0.0.1"), {
        INTAKE_TOKEN: "secret-token",
      }),
    ).toBe(true);
  });
});

describe("file queue store", () => {
  it("fails clearly when the directory is not writable", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alltikerfi-ro-"));
    fs.chmodSync(dir, 0o500);
    try {
      expect(() => writeQueueJson(path.join(dir, "queue.json"), { ok: true })).toThrow(
        QueueStoreError,
      );
      try {
        writeQueueJson(path.join(dir, "queue.json"), { ok: true });
      } catch (error) {
        expect(error).toBeInstanceOf(QueueStoreError);
        if (error instanceof QueueStoreError) {
          expect(error.message).toMatch(/do not persist on serverless/);
          expect(error.message).toMatch(/writable local data/);
        }
      }
    } finally {
      fs.chmodSync(dir, 0o700);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("intake HTTP gating", () => {
  it("does not dump queues or write without the opt-in", async () => {
    const edgesPath = path.join(ROOT, "data", "edges.json");
    const intakePath = path.join(ROOT, "data", "intake-queue.json");
    const quotedPath = path.join(ROOT, "data", "quoted-names.json");
    const opnirPath = path.join(ROOT, "data", "opnir-review-queue.json");
    const before = {
      edges: fs.readFileSync(edgesPath),
      intake: fs.readFileSync(intakePath),
      quoted: fs.readFileSync(quotedPath),
      opnir: fs.readFileSync(opnirPath),
    };

    const closed = { host: "127.0.0.1:38471" };
    const intakeGet = await getIntake(
      new Request("http://127.0.0.1:38471/api/intake", { headers: closed }),
    );
    const intakeBody = (await intakeGet.json()) as {
      persistAllowed: boolean;
      items: unknown[];
    };
    expect(intakeGet.status).toBe(200);
    expect(intakeBody.persistAllowed).toBe(false);
    expect(intakeBody.items).toEqual([]);

    const quotedGet = await getQuotedNames(
      new Request("http://127.0.0.1:38471/api/intake/quoted-names", {
        headers: closed,
      }),
    );
    const quotedBody = (await quotedGet.json()) as {
      persistAllowed: boolean;
      items: unknown[];
    };
    expect(quotedBody.persistAllowed).toBe(false);
    expect(quotedBody.items).toEqual([]);

    const opnirGet = await getOpnir(
      new Request("http://127.0.0.1:38471/api/intake/opnir", { headers: closed }),
    );
    const opnirBody = (await opnirGet.json()) as {
      persistAllowed: boolean;
      items: unknown[];
    };
    expect(opnirBody.persistAllowed).toBe(false);
    expect(opnirBody.items).toEqual([]);

    const persistHeaders = { host: "127.0.0.1:38471" };
    const intakeWrite = await postIntake(
      jsonRequest(
        "http://127.0.0.1:38471/api/intake",
        { ...validProposal, persist: true },
        persistHeaders,
      ),
    );
    expect(intakeWrite.status).toBe(403);
    const intakeWriteBody = (await intakeWrite.json()) as {
      ok: boolean;
      errors: string[];
    };
    expect(intakeWriteBody.ok).toBe(false);
    expect(intakeWriteBody.errors[0]).toBe(intakePersistDeniedMessage());

    const quotedWrite = await postQuotedNames(
      jsonRequest(
        "http://127.0.0.1:38471/api/intake/quoted-names",
        { ...validQuotedName, persist: true },
        persistHeaders,
      ),
    );
    expect(quotedWrite.status).toBe(403);

    const opnirWrite = await postOpnir(
      jsonRequest(
        "http://127.0.0.1:38471/api/intake/opnir",
        { action: "queue", items: [{ id: "x" }] },
        persistHeaders,
      ),
    );
    expect(opnirWrite.status).toBe(403);

    expect(fs.readFileSync(edgesPath).equals(before.edges)).toBe(true);
    expect(fs.readFileSync(intakePath).equals(before.intake)).toBe(true);
    expect(fs.readFileSync(quotedPath).equals(before.quoted)).toBe(true);
    expect(fs.readFileSync(opnirPath).equals(before.opnir)).toBe(true);
  });

  it("still checks a proposal without writing when persist is off", async () => {
    const response = await postIntake(
      jsonRequest("http://127.0.0.1:38471/api/intake", validProposal, {
        host: "127.0.0.1:38471",
      }),
    );
    const body = (await response.json()) as {
      ok: boolean;
      queued: boolean;
      persistAllowed: boolean;
    };
    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.queued).toBe(false);
    expect(body.persistAllowed).toBe(false);
  });

  it("exposes the queue over GET only with opt-in plus loopback", async () => {
    vi.stubEnv("INTAKE_PERSIST", "1");
    const allowed = await getIntake(
      new Request("http://127.0.0.1:38471/api/intake", {
        headers: { host: "127.0.0.1:38471" },
      }),
    );
    const allowedBody = (await allowed.json()) as { persistAllowed: boolean };
    expect(allowedBody.persistAllowed).toBe(true);

    const lan = await getIntake(
      new Request("http://192.168.1.20:38471/api/intake", {
        headers: { host: "192.168.1.20:38471" },
      }),
    );
    const lanBody = (await lan.json()) as {
      persistAllowed: boolean;
      items: unknown[];
      note?: string;
    };
    expect(lanBody.persistAllowed).toBe(false);
    expect(lanBody.items).toEqual([]);
    expect(lanBody.note).toBe(INTAKE_QUEUE_HIDDEN.note);
  });

  it("keeps the default dev bind off the LAN", () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(ROOT, "package.json"), "utf8"),
    ) as { scripts: Record<string, string> };
    expect(pkg.scripts.dev).toContain("127.0.0.1");
    expect(pkg.scripts.dev).not.toContain("0.0.0.0");
    const readme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
    expect(readme).not.toContain("0.0.0.0");
    expect(readme).toContain("INTAKE_PERSIST");
    expect(readme).toContain("do not persist on serverless");
  });
});
