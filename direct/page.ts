// This function is serialized into Chrome. Keep it self-contained.
export type Request = {
  url: string;
  op: "read" | "type" | "click";
  text?: string;
  cursor?: string;
  count: number;
};
// Shared by the passive extension and the Apple Events reader. Only inspect
// delivery metadata. Neither message text nor a missing badge is a receipt.
export function deliveryState(row: HTMLElement) {
  const signals = new Set<string>();
  const inspect = (raw?: string | null) => {
    const s = raw
      ?.trim()
      .toLowerCase()
      .replace(/[_-]+/g, " ")
      .replace(/\s+/g, " ")
      .replace(/[.。!！…]+$/, "")
      .trim();
    if (!s) return;
    if (
      /未(?:能)?确认送达|无法确认送达|确认送达失败|unconfirmed|not confirmed|(?:couldn't|could not|unable to|failed to) confirm/.test(
        s,
      )
    )
      signals.add("unconfirmed");
    else if (
      /^(?:(?:消息)?(?:发送失败|未发送|未送达|投递失败|无法发送)|(?:message )?(?:failed|failed to send(?: message)?|send failed|delivery failed|not sent|not delivered|could not send|couldn't send))(?:[，。,.!！:：\s]+(?:请重试|点击重试|重试|retry|try again|click to retry))?$/.test(
        s,
      )
    )
      signals.add("failed");
    else if (
      /^(?:(?:消息)?(?:已送达|已发送|发送成功|送达成功)|(?:message )?(?:sent|delivered|sent successfully|successfully sent))$/.test(
        s,
      )
    )
      signals.add("delivered");
    else if (
      /^(?:仍在发送中|正在发送|发送中|待发送|排队中|(?:still )?sending|pending|queued)$/.test(
        s,
      )
    )
      signals.add("sending");
  };
  inspect(row.dataset.deliveryStatus);
  for (const node of row.querySelectorAll<HTMLElement>(
    "[data-delivery-status],[role=status]",
  )) {
    inspect(node.dataset.deliveryStatus);
    if (
      node.getAttribute("role") === "status" ||
      !node.dataset.deliveryStatus
    ) {
      inspect(node.innerText);
      inspect(node.getAttribute("aria-label"));
    }
  }
  if (signals.size > 1 || signals.has("unconfirmed")) return "unconfirmed";
  if (signals.has("failed")) return "failed";
  if (signals.has("delivered")) return "delivered";
  return signals.has("sending") ? "sending" : "waiting";
}

export function page(req: Request, classify: typeof deliveryState) {
  if (
    location.href !== req.url ||
    window.top !== window ||
    document.readyState === "loading"
  )
    throw Error("Page changed or still loading");
  const shown = (e: Element) =>
    e.getClientRects().length > 0 &&
    getComputedStyle(e).visibility !== "hidden";
  const all = (s: string) =>
    Array.from(document.querySelectorAll<HTMLElement>(s)).filter(shown);
  const buttons = all('button,[role="button"]');
  const label = (b: HTMLElement) =>
    (b.getAttribute("aria-label") || b.title || b.innerText || "").trim();
  const rows = all("[data-message-id]").filter(
    (e) => !e.parentElement?.closest("[data-message-id]"),
  );
  const last = rows.at(-1)?.dataset.messageId || "";
  const busy = buttons.some((b) =>
    /^(Stop generating|Stop response|停止生成|停止回答)$/i.test(label(b)),
  );
  const role = (e: HTMLElement) =>
    e.dataset.messageRole ||
    e.dataset.messageAuthorRole ||
    e.dataset.role ||
    "";
  const user = (e: HTMLElement) => /^(user|human)$/i.test(role(e));
  const i = rows.findLastIndex(user);
  if (req.op === "read") {
    const message = rows[i];
    const delivery = message ? classify(message) : undefined;
    const replies = rows
      .slice(i + 1)
      .filter(
        (e) => /^(assistant|agent|muse)$/i.test(role(e)) && e.innerText.trim(),
      );
    const status = busy
      ? "generating"
      : replies.length
        ? "reply"
        : (delivery ?? "no-visible-turn");
    const body = message?.innerText
      .replace(/^(?:\u4F60|You)[:\uFF1A]\s*/i, "")
      .replace(/\r/g, "")
      .trim();
    const expected = req.text?.replace(/\r/g, "").trim();
    const matches = expected
      ? body === expected || body?.startsWith(expected + "\n")
      : undefined;
    return {
      status,
      delivery,
      matches,
      cursor: last,
      userId: message?.dataset.messageId,
      replies: replies.slice(-req.count).map((e) => e.innerText.trim()),
      hidden: document.hidden,
    };
  }
  if (
    !req.text?.trim() ||
    !navigator.onLine ||
    busy ||
    all("[aria-modal=true],[role=dialog]").length ||
    buttons.some((b) => /^(Approve|Allow once|批准|允许一次)$/i.test(label(b)))
  )
    throw Error("Offline, busy or awaiting approval");
  if (req.cursor !== last) throw Error("Conversation changed before sending");
  const inputs = all("textarea") as HTMLTextAreaElement[];
  const a = inputs[0],
    box = a?.parentElement?.parentElement?.parentElement;
  if (
    inputs.length !== 1 ||
    !box ||
    a.disabled ||
    a.readOnly ||
    !["消息", "Message"].includes(
      a.getAttribute("aria-label") || a.placeholder,
    ) ||
    box.querySelector("img,video,[role=progressbar],[data-attachment]")
  )
    throw Error("Composer unavailable or contains an attachment");
  if (req.op === "type") {
    if (a.value !== "") throw Error("Existing draft left untouched");
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!.call(a, req.text);
    a.dispatchEvent(
      new InputEvent("input", {
        bubbles: true,
        composed: true,
        inputType: "insertText",
        data: req.text,
      }),
    );
    return { status: "typed" };
  }
  if (req.op !== "click" || a.value !== req.text)
    throw Error("Draft changed. No click");
  const send = buttons.filter(
    (b) =>
      box.contains(b) &&
      /^(发送|Send)$/i.test(label(b)) &&
      !b.matches(":disabled,[aria-disabled=true]"),
  );
  if (send.length !== 1) return { status: "no-button" };
  send[0].click();
  return { status: "clicked" };
}
