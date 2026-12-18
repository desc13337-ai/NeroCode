import { useCallback, useEffect, useState } from "react";
import { Picker, saveProfile } from "../../Profile";
import {
  WinMinimizeIcon,
  WinMaximizeIcon,
  WinRestoreIcon,
  WinCloseIcon,
} from "../titlebar/TitleBar";
import "./Welcome.css";

const SEEN_KEY = "nero.welcome";

export function hasSeenWelcome(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return true;
  }
}

export function markWelcomeSeen(): void {
  try {
    localStorage.setItem(SEEN_KEY, "1");
  } catch {}
}

export function Welcome({ onStart }: { onStart: () => void }): JSX.Element {
  const [closing, setClosing] = useState(false);
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    void window.api.window.isMaximized().then(setMaximized);
    const off = window.api.window.onMaximizedChange(setMaximized);
    return () => off?.();
  }, []);

  const start = useCallback(() => {
    setClosing((wasClosing) => {
      if (wasClosing) return wasClosing;
      markWelcomeSeen();
      window.setTimeout(onStart, 260);
      return true;
    });
  }, [onStart]);

  const [step, next] = useState(0);
  const [agent, pick] = useState(0);
  const [name, rename] = useState("");
  function advance() {
    if (step < 2) next(step + 1);
    else {
      saveProfile(agent, name);
      start();
    }
  }
  return (
    <div
      className={`welcome${closing ? " welcome--closing" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label="Welcome to NeroCode"
    >
      <div className="welcome__winbtns">
        <button
          type="button"
          className="welcome__win-btn"
          aria-label="Minimize"
          onClick={() => void window.api.window.minimize()}
        >
          <WinMinimizeIcon />
        </button>
        <button
          type="button"
          className="welcome__win-btn"
          aria-label={maximized ? "Restore" : "Maximize"}
          onClick={() =>
            void window.api.window.toggleMaximize().then(setMaximized)
          }
        >
          {maximized ? <WinRestoreIcon /> : <WinMaximizeIcon />}
        </button>
        <button
          type="button"
          className="welcome__win-btn welcome__win-btn--close"
          aria-label="Close"
          onClick={() => void window.api.window.close()}
        >
          <WinCloseIcon />
        </button>
      </div>

      <form
        className="intro"
        onSubmit={(e) => {
          e.preventDefault();
          advance();
        }}
      >
        <div key={step} className="scene">
          {step === 0 ? (
            <h1>
              Nero<span>Code</span>
            </h1>
          ) : step === 1 ? (
            <>
              <h2>Choose your agent</h2>
              <Picker agent={agent} pick={pick} />
            </>
          ) : (
            <>
              <h2>Enter your name</h2>
              <input
                autoFocus
                placeholder="Your name (optional)"
                maxLength={40}
                value={name}
                onChange={(e) => rename(e.target.value)}
              />
            </>
          )}
        </div>
        <footer>
          {step > 0 && (
            <button type="button" onClick={() => next(step - 1)}>
              Back
            </button>
          )}
          <button className="primary">
            {step === 2 ? "Get started" : "Continue"}
          </button>
        </footer>
      </form>
    </div>
  );
}
