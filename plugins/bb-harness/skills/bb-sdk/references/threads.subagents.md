# bb SDK: threads.subagents

3 methods of `threads.subagents`: threads: read, start, send to, stop, organise.
Call one from a script with `await tools.bb({ method, args })`. Never pass `signal`.
Generated from the SDK's types by `scripts/generate-sdk-catalog.mjs`; do not edit.

## threads.subagents.cancel

`args`:

```ts
{
  childRef: string;
  threadId: string;
}
```

Returns: `{ childRef: string; status: "cancelled"; }`

## threads.subagents.list

`args`:

```ts
{
  threadId: string;
}
```

Returns: `{ childRef: string; parentToolCallId: string; label: string; subagentType: string; status: "completed" | "failed" | "cancelled" | "running"; model?: string | undefined; progress?: { durationMs?: number | undefined; turnCount?: number | undefined; toolCallCount?: number | undefined; tokensUsed?: num…`

## threads.subagents.tell

`args`:

```ts
{
  childRef: string;
  text: string;
  threadId: string;
}
```

Returns: `{ childRef: string; messageId: string; }`

The types named above are in `references/threads.types.md`.
