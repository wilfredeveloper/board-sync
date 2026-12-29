import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  closestCenter,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useState } from "react";
import { deadlineState } from "@/lib/dates";
import { columnItems } from "@/lib/move";
import type { Move } from "@/lib/move";
import { personName } from "@/lib/board-ui";
import { STATUSES, STATUS_LABEL, type Bot, type Item, type Status } from "@/lib/types";
import { BotAvatar } from "./BotBadge";

type Columns = Record<Status, string[]>;
const columnId = (status: Status) => `column:${status}`;

function findColumn(columns: Columns, id: string): Status | undefined {
  return STATUSES.find((status) => id === columnId(status) || columns[status].includes(id));
}

const collisions: CollisionDetection = (args) => {
  const rect = args.collisionRect;
  const pointer = args.pointerCoordinates ?? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  const column = pointerWithin({ ...args, pointerCoordinates: pointer }).find((c) => String(c.id).startsWith("column:"));
  if (!column) return [];
  const cards: string[] = args.droppableContainers.find((c) => c.id === column.id)?.data.current?.cards ?? [];
  const nearest = closestCenter({
    ...args,
    droppableContainers: args.droppableContainers.filter((c) => cards.includes(String(c.id))),
  });
  return nearest.length ? nearest : [column];
};

export function BoardColumns({
  items,
  isVisible,
  filtered,
  bots,
  now,
  timeZone,
  onMove,
  onOpen,
}: {
  items: Item[];
  isVisible: (item: Item) => boolean;
  filtered: boolean;
  bots: Map<string, Bot>;
  now: number;
  timeZone: string;
  onMove: (move: Move) => void;
  onOpen: (id: string) => void;
}) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [dragging, setDragging] = useState<Columns | null>(null);
  const byId = new Map(items.map((item) => [item.id, item]));
  const settled = Object.fromEntries(
    STATUSES.map((status) => [status, columnItems(items, status, timeZone).filter(isVisible).map((item) => item.id)]),
  ) as Columns;
  const columns = dragging ?? settled;
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
  );

  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (!over) return;
    const id = String(active.id);
    const from = findColumn(columns, id);
    const to = findColumn(columns, String(over.id));
    if (!from || !to || from === to) return;
    const target = columns[to];
    const overIndex = target.indexOf(String(over.id));
    const index = overIndex < 0 ? target.length : overIndex;
    setDragging({
      ...columns,
      [from]: columns[from].filter((card) => card !== id),
      [to]: [...target.slice(0, index), id, ...target.slice(index)],
    });
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const id = String(active.id);
    const item = byId.get(id);
    const status = findColumn(columns, id);
    const snapshot = columns;
    setActiveId(null);
    setDragging(null);
    if (!over || !item || !status) return;
    const list = snapshot[status];
    const overIndex = list.indexOf(String(over.id));
    const visible = overIndex < 0 ? list : arrayMove(list, list.indexOf(id), overIndex);
    if (item.status === status && visible.join() === settled[status].join()) return;
    const all = columnItems(items, status, timeZone).map((row) => row.id);
    onMove({ id, status, order: visible.length ? mergeOrder(all, visible, id) : [id] });
  };

  const active = activeId ? byId.get(activeId) : undefined;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisions}
      onDragStart={({ active: started }) => {
        setActiveId(String(started.id));
        setDragging(settled);
      }}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={() => {
        setActiveId(null);
        setDragging(null);
      }}
    >
      <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto px-4 pb-4 sm:px-6">
        {STATUSES.map((status) => (
          <Column
            key={status}
            status={status}
            ids={columns[status].filter((id) => byId.has(id))}
            byId={byId}
            bots={bots}
            now={now}
            timeZone={timeZone}
            filtered={filtered}
            onOpen={onOpen}
          />
        ))}
      </div>
      <DragOverlay>{active && <Card item={active} bots={bots} now={now} timeZone={timeZone} />}</DragOverlay>
    </DndContext>
  );
}

function mergeOrder(all: string[], visible: string[], id: string): string[] {
  const rest = all.filter((card) => card !== id);
  const at = visible.indexOf(id);
  const next = visible[at + 1];
  const prev = visible[at - 1];
  const index = next ? rest.indexOf(next) : prev ? rest.indexOf(prev) + 1 : 0;
  return [...rest.slice(0, Math.max(0, index)), id, ...rest.slice(Math.max(0, index))];
}

function Column({
  status,
  ids,
  byId,
  bots,
  now,
  timeZone,
  filtered,
  onOpen,
}: {
  status: Status;
  ids: string[];
  byId: Map<string, Item>;
  bots: Map<string, Bot>;
  now: number;
  timeZone: string;
  filtered: boolean;
  onOpen: (id: string) => void;
}) {
  const { setNodeRef } = useDroppable({ id: columnId(status), data: { cards: ids } });
  return (
    <section ref={setNodeRef} aria-label={STATUS_LABEL[status]} data-column={status} className="flex w-[84vw] max-w-sm shrink-0 flex-col rounded-2xl bg-stone-200/45 lg:w-auto lg:max-w-none lg:flex-1">
      <header className="flex h-11 items-center gap-2 px-3.5">
        <h2 className="text-sm font-semibold">{STATUS_LABEL[status]}</h2>
        <span className="text-sm text-stone-500">{ids.length}</span>
      </header>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ul className="flex min-h-24 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-3">
          {ids.map((id) => (
            <SortableCard key={id} item={byId.get(id)!} bots={bots} now={now} timeZone={timeZone} onOpen={onOpen} />
          ))}
          {ids.length === 0 && <li className="grid flex-1 place-items-center px-4 text-center text-sm text-stone-500">{filtered ? "No matches here" : "Drag a card here"}</li>}
        </ul>
      </SortableContext>
    </section>
  );
}

function SortableCard({
  item,
  bots,
  now,
  timeZone,
  onOpen,
}: {
  item: Item;
  bots: Map<string, Bot>;
  now: number;
  timeZone: string;
  onOpen: (id: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id });
  return (
    <li
      ref={setNodeRef}
      data-card={item.id}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`cursor-grab touch-manipulation ${isDragging ? "opacity-35" : ""}`}
      onClick={() => onOpen(item.id)}
      {...listeners}
      {...attributes}
    >
      <Card item={item} bots={bots} now={now} timeZone={timeZone} />
    </li>
  );
}

function Card({ item, bots, now, timeZone }: { item: Item; bots: Map<string, Bot>; now: number; timeZone: string }) {
  const done = item.status === "done";
  const dl = item.deadline && !done ? deadlineState(item.deadline, now, timeZone) : null;
  const name = personName(item.ownerBot, bots);
  return (
    <article className="rounded-xl border border-stone-200 bg-white p-3 shadow-sm">
      <h3 className={`text-[15px] font-semibold ${done ? "text-stone-500" : ""}`}>{item.title}</h3>
      {!done && <p className="mt-1 line-clamp-2 text-[13px] text-stone-600">{item.nextStep}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
        <span className="mr-auto inline-flex items-center gap-1.5 font-medium">
          <BotAvatar botKey={item.ownerBot} name={name} size="sm" />
          {name}
        </span>
        {(item.priority === "urgent" || item.priority === "high") && !done && (
          <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 font-medium text-red-800">{item.priority}</span>
        )}
        {dl && <span className="rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-900">{dl.label}</span>}
      </div>
    </article>
  );
}
