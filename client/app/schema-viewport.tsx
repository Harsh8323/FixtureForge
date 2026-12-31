import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
} from "react";
import { Minus, Plus, SlidersHorizontal } from "lucide-react";
import "./schema-viewport.css";

const MIN_ZOOM = 0.025;
const MAX_ZOOM = 2;
const clampZoom = (zoom: number) =>
  Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
type Point = { x: number; y: number };
type View = { zoom: number; left: number; top: number };
type Position = { left: number; top: number; behavior?: ScrollBehavior };
type SafariGesture = Event & {
  scale: number;
  clientX: number;
  clientY: number;
};

export type SchemaViewportHandle = {
  element: () => HTMLDivElement | null;
  zoom: () => number;
  setView: (zoom: number, position: Position) => void;
};

export function SchemaViewport({
  ref,
  width,
  height,
  onFit,
  onPinchStart,
  onBackgroundPointerDown,
  beforeZoom,
  afterZoom,
  children,
}: {
  ref: Ref<SchemaViewportHandle>;
  width: number;
  height: number;
  onFit: () => void;
  onPinchStart: () => void;
  onBackgroundPointerDown: (event: ReactPointerEvent) => void;
  beforeZoom: ReactNode;
  afterZoom: ReactNode;
  children: ReactNode;
}) {
  const [expanded, expand] = useState(false);
  const canvas = useRef<HTMLDivElement>(null);
  const currentZoom = useRef(1);
  const pending = useRef<View | null>(null);
  const frame = useRef(0);
  const [zoom, showZoom] = useState(1);

  function apply(view: View, behavior: ScrollBehavior = "instant") {
    const el = canvas.current;
    if (!el) return;
    if (view.zoom !== currentZoom.current) {
      currentZoom.current = view.zoom;
      el.style.setProperty("--schema-zoom", String(view.zoom));
      // Only the controls re-render. The schema and its connectors are unchanged.
      showZoom(view.zoom);
    }
    el.scrollTo({ left: view.left, top: view.top, behavior });
  }

  function transform(factor: number, from: Point, to = from) {
    const el = canvas.current;
    if (!el) return;
    const view = pending.current ?? {
      zoom: currentZoom.current,
      left: el.scrollLeft,
      top: el.scrollTop,
    };
    const nextZoom = clampZoom(view.zoom * factor);
    const ratio = nextZoom / view.zoom;
    if (ratio === 1 && from.x === to.x && from.y === to.y) return;
    pending.current = {
      zoom: nextZoom,
      left: Math.max(0, (view.left + from.x) * ratio - to.x),
      top: Math.max(0, (view.top + from.y) * ratio - to.y),
    };
    if (!frame.current)
      frame.current = requestAnimationFrame(() => {
        frame.current = 0;
        const next = pending.current;
        pending.current = null;
        if (next) apply(next);
      });
  }

  useImperativeHandle(ref, () => ({
    element: () => canvas.current,
    zoom: () => currentZoom.current,
    setView: (zoom, { left, top, behavior }) => {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      pending.current = null;
      apply({ zoom: clampZoom(zoom), left, top }, behavior);
    },
  }));

  useEffect(() => {
    const el = canvas.current!;
    const touches = new Map<number, Point>();
    let origin: Point | undefined;
    let dragged = false;
    let touchOnHandle = false;
    let skipTouchClickUntil = 0;
    let safariScale: number | undefined;
    function local(x: number, y: number): Point {
      const rect = el.getBoundingClientRect();
      return { x: x - rect.left, y: y - rect.top };
    }
    function wheel(event: WheelEvent) {
      const mode = event.deltaMode;
      // Vertical mouse wheel and trackpad pinch zoom. Horizontal and Shift
      // scrolling keep the canvas's native panning behavior.
      if (
        !event.cancelable ||
        !event.deltaY ||
        (!(event.ctrlKey || event.metaKey) && (event.shiftKey || event.deltaX))
      )
        return;
      event.preventDefault();
      if (safariScale !== undefined || touches.size > 1) return;
      const unit =
        mode === WheelEvent.DOM_DELTA_LINE
          ? 16
          : mode === WheelEvent.DOM_DELTA_PAGE
            ? el.clientHeight
            : 1;
      const delta = Math.max(-250, Math.min(250, event.deltaY * unit));
      transform(
        Math.exp(-delta * (event.ctrlKey ? 0.008 : 0.0025)),
        local(event.clientX, event.clientY),
      );
    }

    function down(event: PointerEvent) {
      if (event.pointerType !== "touch") return;
      const point = local(event.clientX, event.clientY);
      if (!touches.size) {
        dragged = false;
        origin = point;
        skipTouchClickUntil = 0;
        touchOnHandle =
          event.target instanceof Element &&
          !!event.target.closest(".handle[data-draggable]");
      }
      touches.set(event.pointerId, point);
      if (touches.size > 1) {
        if (touches.size === 2) onPinchStart();
        touchOnHandle = false;
        dragged = true;
      }
    }
    function move(event: PointerEvent) {
      const previous = touches.get(event.pointerId);
      if (!previous) return;
      const point = local(event.clientX, event.clientY);
      touches.set(event.pointerId, point);
      if (touches.size > 2) return;
      const other = [...touches].find(([id]) => id !== event.pointerId)?.[1];
      if (other) {
        const mid = (finger: Point) => ({
          x: (finger.x + other.x) / 2,
          y: (finger.y + other.y) / 2,
        });
        const distance = (finger: Point) =>
          Math.max(1, Math.hypot(finger.x - other.x, finger.y - other.y));
        transform(
          distance(point) / distance(previous),
          mid(previous),
          mid(point),
        );
      } else if (dragged) {
        if (!touchOnHandle) transform(1, previous, point);
      } else if (
        origin &&
        Math.hypot(point.x - origin.x, point.y - origin.y) > 5
      ) {
        dragged = true;
        if (!touchOnHandle) transform(1, origin, point);
      }
    }
    function end(event: PointerEvent) {
      if (!touches.delete(event.pointerId)) return;
      if (dragged) skipTouchClickUntil = performance.now() + 400;
    }
    function click(event: MouseEvent) {
      if (
        event.detail &&
        (event as PointerEvent).pointerType !== "mouse" &&
        (touches.size > 0 || performance.now() < skipTouchClickUntil)
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    function safariStart(event: Event) {
      event.preventDefault();
      if (!touches.size) safariScale = 1;
    }
    function safariChange(event: Event) {
      event.preventDefault();
      const { scale, clientX, clientY } = event as SafariGesture;
      if (!(scale > 0) || touches.size || safariScale === undefined) return;
      const anchor =
        Number.isFinite(clientX) && Number.isFinite(clientY)
          ? local(clientX, clientY)
          : { x: el.clientWidth / 2, y: el.clientHeight / 2 };
      transform(scale / safariScale, anchor);
      safariScale = scale;
    }
    function safariEnd(event: Event) {
      event.preventDefault();
      safariScale = undefined;
    }

    el.addEventListener("wheel", wheel, { passive: false });
    // Capture touch events from the entire canvas, including buttons on cards.
    el.addEventListener("pointerdown", down, true);
    el.addEventListener("pointermove", move, true);
    el.addEventListener("pointerup", end, true);
    el.addEventListener("pointercancel", end, true);
    el.addEventListener("click", click, true);
    el.addEventListener("gesturestart", safariStart, { passive: false });
    el.addEventListener("gesturechange", safariChange, { passive: false });
    el.addEventListener("gestureend", safariEnd, { passive: false });
    return () => {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      pending.current = null;
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("pointerdown", down, true);
      el.removeEventListener("pointermove", move, true);
      el.removeEventListener("pointerup", end, true);
      el.removeEventListener("pointercancel", end, true);
      el.removeEventListener("click", click, true);
      el.removeEventListener("gesturestart", safariStart);
      el.removeEventListener("gesturechange", safariChange);
      el.removeEventListener("gestureend", safariEnd);
    };
  }, []);

  function step(factor: number) {
    const el = canvas.current!;
    transform(factor, { x: el.clientWidth / 2, y: el.clientHeight / 2 });
  }
  return (
    <>
      <div
        ref={canvas}
        className="canvas dots schemaViewport"
        role="region"
        aria-label="Schema canvas"
        aria-describedby="schema-zoom-help"
        style={
          {
            "--schema-width": width + "px",
            "--schema-height": height + "px",
          } as CSSProperties
        }
        onPointerDown={(e) => {
          expand(false);
          onBackgroundPointerDown(e);
        }}
      >
        <div className="schemaExtent">
          <div className="plane">{children}</div>
        </div>
      </div>
      <div
        className="tools"
        data-expanded={expanded}
        role="group"
        aria-label="Schema controls"
      >
        {beforeZoom}
        <button
          className="icon dockToggle"
          title="Canvas options"
          aria-label="Canvas options"
          aria-expanded={expanded}
          onClick={() => expand(!expanded)}
        >
          <SlidersHorizontal />
        </button>
        <span id="schema-zoom-help" className="sr-only">
          Scroll or pinch over the canvas to zoom. Drag to pan. You can also use
          the zoom buttons.
        </span>
        <button
          className="icon"
          title="Zoom out"
          aria-label="Zoom out"
          disabled={zoom <= MIN_ZOOM}
          onClick={() => step(1 / 1.2)}
        >
          <Minus />
        </button>
        <button
          title="Fit schema"
          aria-label="Fit schema"
          className="schemaZoomValue"
          onClick={onFit}
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          className="icon"
          title="Zoom in"
          aria-label="Zoom in"
          disabled={zoom >= MAX_ZOOM}
          onClick={() => step(1.2)}
        >
          <Plus />
        </button>
        <i className="separator" />
        {afterZoom}
      </div>
    </>
  );
}
