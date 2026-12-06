import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import {
  COMMITTED_RECORDINGS_ROOT,
  createBridgeDeltaEventCollector,
  firstPartyReplayBridge,
  RECORDINGS_CHECKOUT_ROOT,
  replayRecording,
  runFirstPartyRecordedConformance,
} from "@bb/provider-bridge-protocol/testing";

it("reproduces every recorded matrix cell", async () => {
  const run = await runFirstPartyRecordedConformance({
    servesProvider: (providerId) => providerId.startsWith("acp-"),
    label: "acp",
  });
  expect(run.cells.length).toBeGreaterThan(0);
  console.info(run.report);
  expect(run.failures).toEqual([]);
}, 240_000);

it("replays Grok capability snapshots with their protocol values intact", async () => {
  const recordingDir = join(
    COMMITTED_RECORDINGS_ROOT,
    "acp-grok",
    "capability-discovery",
  );
  const { launch, profile } = firstPartyReplayBridge(
    "acp-grok",
    RECORDINGS_CHECKOUT_ROOT,
  );
  const collector = createBridgeDeltaEventCollector("acp-grok");
  const run = await replayRecording({
    recordingDir,
    providerId: "acp-grok",
    bridge: launch,
    profile,
    createAssembler: () => collector,
    timeoutMs: 60_000,
  });

  expect(run.stalls).toEqual([]);
  const messages = run.lines.flatMap((line) => {
    try {
      const message = JSON.parse(line) as {
        method?: string;
        params?: Record<string, unknown>;
      };
      return message.method === "acp/capabilities/snapshot" ? [message] : [];
    } catch {
      return [];
    }
  });
  expect(messages).toHaveLength(1);
  expect(messages[0]?.params).toMatchObject({
    threadId: "grok-capabilities",
    capabilities: {
      models: [
        {
          modelId: "grok-test",
          totalContextTokens: 500_000,
          supportsReasoningEffort: true,
          reasoningEffort: "high",
          reasoningEfforts: [
            { id: "xhigh", name: "Extra High" },
            { id: "high", name: "High", default: true },
            { id: "medium" },
          ],
        },
      ],
      commands: [
        { name: "compact", description: "Compact the session" },
        { name: "goal", inputHint: "Describe the goal" },
      ],
      cancelRewind: true,
      sessionRecap: true,
      fsNotify: true,
      hooks: {
        blockingEvents: ["pre_tool_use", "stop"],
        decisions: ["deny", "block"],
        stopSignals: ["continue", "stopReason"],
      },
      toolOverrides: {
        x_keyword_search: true,
        x_semantic_search: true,
        x_user_search: false,
        x_thread_fetch: false,
      },
    },
  });
}, 90_000);

it("replays Grok model and reasoning selection with exact context transitions", async () => {
  const recordingDir = join(COMMITTED_RECORDINGS_ROOT, "acp-grok", "models");
  const { launch, profile } = firstPartyReplayBridge(
    "acp-grok",
    RECORDINGS_CHECKOUT_ROOT,
  );
  const collector = createBridgeDeltaEventCollector("acp-grok");
  const run = await replayRecording({
    recordingDir,
    providerId: "acp-grok",
    bridge: launch,
    profile,
    createAssembler: () => collector,
    timeoutMs: 60_000,
  });

  expect(run.stalls).toEqual([]);
  expect(
    run.events
      .filter((event) => event.type === "thread/contextWindowUsage/updated")
      .map((event) => event.contextWindowUsage),
  ).toMatchObject([
    { usedTokens: 0, modelContextWindow: 500_000, estimated: false },
    { usedTokens: 17_504, modelContextWindow: 256_000, estimated: false },
    { usedTokens: null, modelContextWindow: null, estimated: false },
    { usedTokens: 17_504, modelContextWindow: 500_000, estimated: false },
  ]);
  expect(
    run.events.filter((event) => event.type === "turn/completed"),
  ).toMatchObject([
    { status: "completed" },
    { status: "completed" },
    { status: "completed" },
  ]);
  const messages = run.lines.flatMap((line) => {
    try {
      return [JSON.parse(line) as { method?: string; error?: unknown }];
    } catch {
      return [];
    }
  });
  expect(messages.filter((message) => message.error !== undefined)).toEqual([
    {
      jsonrpc: "2.0",
      id: 4,
      error: {
        code: -32000,
        message:
          'Reasoning level "max" is not supported by model "fake/gen-2".',
      },
    },
  ]);
  expect(
    messages.filter((message) => message.method === "thread/identity"),
  ).toHaveLength(1);
  const requests = readFileSync(
    join(recordingDir, "bridge→provider.ndjson"),
    "utf8",
  )
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { line: string })
    .map(
      (entry) =>
        JSON.parse(entry.line) as {
          method?: string;
          params?: { configId?: string; value?: string };
        },
    );
  expect(
    requests
      .filter((request) => request.method === "session/set_config_option")
      .map((request) => [request.params?.configId, request.params?.value]),
  ).toEqual([
    ["model", "fake/strong"],
    ["effort", "high"],
    ["model", "fake/gen-2"],
    ["effort", "medium"],
    ["model", "fake/default"],
  ]);
  expect(JSON.stringify(run.events)).not.toContain("x.ai");
}, 90_000);

it("replays Grok authentication method order, rejection, and recovery", async () => {
  const recordingDir = join(COMMITTED_RECORDINGS_ROOT, "acp-grok", "auth");
  const { launch, profile } = firstPartyReplayBridge(
    "acp-grok",
    RECORDINGS_CHECKOUT_ROOT,
  );
  const collector = createBridgeDeltaEventCollector("acp-grok");
  const run = await replayRecording({
    recordingDir,
    providerId: "acp-grok",
    bridge: launch,
    profile,
    createAssembler: () => collector,
    timeoutMs: 60_000,
  });

  expect(run.stalls).toEqual([]);
  const requests = readFileSync(
    join(recordingDir, "bridge→provider.ndjson"),
    "utf8",
  )
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { line: string })
    .map(
      (entry) =>
        JSON.parse(entry.line) as {
          method?: string;
          params?: { methodId?: string };
        },
    );
  const flow = requests.map((request) =>
    request.method === "authenticate"
      ? `authenticate:${request.params?.methodId}`
      : (request.method ?? ""),
  );
  expect(flow).toEqual([
    "initialize",
    "authenticate:cached_token",
    "session/new",
    "session/prompt",
    "initialize",
    "authenticate:cached_token",
    "initialize",
    "authenticate:cached_token",
    "session/load",
  ]);
  const responses = readFileSync(
    join(recordingDir, "bridge→runtime.ndjson"),
    "utf8",
  )
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { line: string })
    .map(
      (entry) =>
        JSON.parse(entry.line) as {
          id?: number;
          error?: { message?: string };
          result?: { providerThreadId?: string };
        },
    );
  expect(
    responses.find((message) => message.id === 4)?.error?.message,
  ).toContain("expired credentials");
  expect(responses.find((message) => message.id === 4)?.result).toBeUndefined();
  expect(
    responses.find((message) => message.id === 1)?.result?.providerThreadId,
  ).toBe(
    responses.find((message) => message.id === 5)?.result?.providerThreadId,
  );
  expect(JSON.stringify(run.events)).not.toContain("x.ai");
  expect(JSON.stringify(requests)).not.toContain("xai-");
}, 90_000);

it("replays Grok image and embedded prompt blocks", async () => {
  const recordingDir = join(COMMITTED_RECORDINGS_ROOT, "acp-grok", "prompts");
  const { launch, profile } = firstPartyReplayBridge(
    "acp-grok",
    RECORDINGS_CHECKOUT_ROOT,
  );
  const collector = createBridgeDeltaEventCollector("acp-grok");
  const run = await replayRecording({
    recordingDir,
    providerId: "acp-grok",
    bridge: launch,
    profile,
    createAssembler: () => collector,
    timeoutMs: 60_000,
  });

  expect(run.stalls).toEqual([]);
  const requests = readFileSync(
    join(recordingDir, "bridge→provider.ndjson"),
    "utf8",
  )
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { line: string })
    .map(
      (entry) =>
        JSON.parse(entry.line) as {
          method?: string;
          params?: { prompt?: unknown[] };
        },
    );
  const prompt = requests.find((request) => request.method === "session/prompt")
    ?.params?.prompt;
  expect(prompt).toEqual([
    { type: "text", text: "REDACTED_TEXT" },
    {
      type: "image",
      data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      mimeType: "image/png",
    },
    {
      type: "resource",
      resource: {
        uri: expect.stringMatching(/^file:\/\/.+\/note\.txt$/u),
        mimeType: "text/plain",
        text: "REDACTED_TEXT",
      },
    },
  ]);
  expect(
    run.events.filter((event) => event.type === "turn/completed"),
  ).toMatchObject([{ status: "completed" }]);
  expect(JSON.stringify(run.events)).not.toContain("x.ai");
  expect(JSON.stringify(requests)).not.toContain("xai-");
  expect(JSON.stringify(requests)).not.toContain("EMBED_OK");
}, 90_000);

it("replays Grok session metadata with exact Unicode title and continuity", async () => {
  const recordingDir = join(
    COMMITTED_RECORDINGS_ROOT,
    "acp-grok",
    "session-metadata",
  );
  const { launch, profile } = firstPartyReplayBridge(
    "acp-grok",
    RECORDINGS_CHECKOUT_ROOT,
  );
  const collector = createBridgeDeltaEventCollector("acp-grok");
  const run = await replayRecording({
    recordingDir,
    providerId: "acp-grok",
    bridge: launch,
    profile,
    createAssembler: () => collector,
    timeoutMs: 60_000,
  });

  expect(run.stalls).toEqual([]);
  expect(
    run.events.filter((event) => event.type === "thread/name/updated"),
  ).toMatchObject([{ threadName: "FIRST 😀 مراجعة", source: "agent" }]);
  expect(
    run.events.filter((event) => event.type === "turn/completed"),
  ).toMatchObject([{ status: "completed" }, { status: "completed" }]);
  expect(JSON.stringify(run.events)).not.toContain("x.ai");
}, 90_000);

it("replays Grok command replacement and bb skill invocation with exact metadata", async () => {
  const recordingDir = join(
    COMMITTED_RECORDINGS_ROOT,
    "acp-grok",
    "commands-skills",
  );
  const { launch, profile } = firstPartyReplayBridge(
    "acp-grok",
    RECORDINGS_CHECKOUT_ROOT,
  );
  const collector = createBridgeDeltaEventCollector("acp-grok");
  const run = await replayRecording({
    recordingDir,
    providerId: "acp-grok",
    bridge: launch,
    profile,
    createAssembler: () => collector,
    timeoutMs: 60_000,
  });

  expect(run.stalls).toEqual([]);
  expect(
    run.events.flatMap((event) =>
      event.type === "thread/extensionState/updated" &&
      event.kind === "bb/provider-commands"
        ? [event.payload]
        : [],
    ),
  ).toEqual([
    {
      commands: [
        { name: "review", description: "Review the current diff" },
        { name: "web", description: "Search the web", inputHint: "query" },
      ],
    },
    {
      commands: [
        { name: "web", description: "Search the web", inputHint: "query" },
        { name: "مراجعة", description: "Проверить 😀" },
        { name: "goal", description: "Set a goal", inputHint: "objective" },
      ],
    },
  ]);
  expect(
    run.events.filter((event) => event.type === "turn/completed"),
  ).toMatchObject([
    { status: "completed" },
    { status: "completed" },
    { status: "completed" },
  ]);
  expect(
    run.events.filter((event) => event.type === "turn/input/accepted"),
  ).toMatchObject([
    { clientRequestId: "creq_aaaaaaaaaa" },
    { clientRequestId: "creq_bbbbbbbbbb" },
    { clientRequestId: "creq_cccccccccc" },
  ]);
  expect(JSON.stringify(run.events)).not.toContain("x.ai");
}, 90_000);
