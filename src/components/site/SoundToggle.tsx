import { useEffect, useRef, useState } from "react";
import { startAmbience } from "@/lib/ambience";

/**
 * "Sound" button for the homepage night ambience (src/lib/ambience.ts). Off by default:
 * browsers only allow audio after a click, and visitors should choose it anyway.
 */
export function SoundToggle() {
  const [on, setOn] = useState(false);
  const stop = useRef<(() => void) | null>(null);

  useEffect(() => () => stop.current?.(), []);

  const toggle = () => {
    if (on) {
      stop.current?.();
      stop.current = null;
    } else {
      // created inside the click handler, so the browser lets the audio start
      stop.current = startAmbience();
    }
    setOn(!on);
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={on}
      aria-label={on ? "Turn ambient sound off" : "Turn ambient sound on"}
      // icon only on phones, where the dock and assistant button already crowd the screen
      className="sound-toggle glass fixed left-4 z-40 flex items-center gap-2.5 rounded-full px-3.5 py-3 text-xs uppercase tracking-[0.2em] text-foreground shadow-rim md:bottom-6 md:left-6 md:px-4"
    >
      <span aria-hidden className={`sound-bars${on ? " is-on" : ""}`}>
        <i />
        <i />
        <i />
        <i />
      </span>
      <span className="hidden md:inline">{on ? "Sound on" : "Sound"}</span>
    </button>
  );
}
