// One finding for each rule @jfalava/ts-standard/oxlint and /oxlint/effect publish.
import { Effect } from "effect";
import { vi } from "vitest";

import { makeClock } from "./clock";

declare const input: unknown;
declare const value: { readonly _tag: "A" | "B" };
declare const kind: string;

vi.mock("./clock");

export const text = input as string;

export const program = Effect.fail(value).pipe(
  Effect.catchAll((error) => (error._tag === "A" ? Effect.succeed(1) : Effect.fail(error))),
);

export const isA = value._tag === "A";

export const tagged = { _tag: "A" };

export const size = kind === "s" ? 1 : kind === "m" ? 2 : 3;

export const clock = makeClock;
