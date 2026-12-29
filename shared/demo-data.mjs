function item(partial, now) {
  return {
    collaboratorBots: [],
    links: [],
    createdAt: now,
    updatedAt: now,
    history: [{ at: now, by: partial.ownerBot, note: "Added in the demo. This task is made up." }],
    revision: 1,
    ...partial,
  };
}

function dayOffset(days) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function demoBoard(now = new Date().toISOString()) {
  return {
    schemaVersion: 1,
    timezone: "UTC",
    updatedAt: now,
    companionName: "Demo companion",
    bots: [
      { key: "demo-harbor", name: "Demo Harbor" },
      { key: "demo-ledger", name: "Demo Ledger" },
      { key: "demo-plot", name: "Demo Plot" },
    ],
    items: [
      item({
        id: "demo-ferry-tickets",
        title: "Book the Saturday ferry",
        ownerBot: "demo-harbor",
        status: "waiting-on-you",
        priority: "urgent",
        deadline: dayOffset(2),
        summary: "Made-up trip: two seats on the morning ferry, window side if it is free.",
        nextStep: "Confirm the passenger names so Demo Harbor can hold the seats.",
        links: [{ label: "Demo timetable", url: "https://example.com/demo-ferry" }],
      }, now),
      item({
        id: "demo-venue-ramp",
        title: "Ask the hall about the side ramp",
        ownerBot: "demo-plot",
        status: "pending",
        priority: "high",
        deadline: dayOffset(8),
        summary: "Made-up garden club meeting. The hall listing does not say whether the side door has a ramp.",
        nextStep: "Ask the hall manager and write the answer on this card.",
      }, now),
      item({
        id: "demo-seed-order",
        title: "Price the spring seed order",
        ownerBot: "demo-plot",
        collaboratorBots: ["demo-ledger"],
        status: "in-progress",
        priority: "normal",
        deadline: dayOffset(14),
        summary: "Made-up shopping list for tomatoes, beans, and herbs. Demo Ledger is checking last year's prices.",
        nextStep: "Finish the price comparison and suggest a total.",
      }, now),
      item({
        id: "demo-receipt-folder",
        title: "File the December receipts",
        ownerBot: "demo-ledger",
        status: "pending",
        priority: "low",
        deadline: null,
        summary: "Made-up household receipts waiting in a folder named Demo receipts.",
        nextStep: "Sort them by shop and list anything missing.",
      }, now),
      item({
        id: "demo-thank-you",
        title: "Send the thank-you note",
        ownerBot: "demo-harbor",
        status: "done",
        priority: "normal",
        deadline: dayOffset(-10),
        summary: "Made-up note after a borrowed ladder was returned.",
        nextStep: "Nothing left. This demo card is already done.",
        history: [
          { at: now, by: "demo-harbor", note: "Drafted a short thank-you. Made-up demo task." },
          { at: now, by: "owner", note: "Marked done" },
        ],
      }, now),
    ],
  };
}

export function emptyBoard() {
  return {
    schemaVersion: 1,
    timezone: "UTC",
    updatedAt: new Date().toISOString(),
    companionName: null,
    bots: [],
    items: [],
  };
}
