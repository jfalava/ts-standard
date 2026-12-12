// One finding for each rule @jfalava/ts-standard/oxlint publishes.
import { vi } from "vitest";

declare const input: unknown;

vi.mock("./clock");

export const text = input as string;
