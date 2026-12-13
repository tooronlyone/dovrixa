"use client";

import { useState } from "react";
import { STARTER_LANGUAGES, STARTER_MESSAGES, type StarterLanguage } from "@/lib/starter-messages";

const STORAGE_KEY = "dovrixa-starter-language";

function savedLanguage(): StarterLanguage {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "ur" ? "ur" : "en";
  } catch {
    return "en";
  }
}

/** Rendered only after the board has loaded in the browser, so reading localStorage here is safe. */
export default function StarterMessages({ onPick }: { onPick: (text: string) => void }) {
  const [language, setLanguage] = useState<StarterLanguage>(savedLanguage);

  function choose(next: StarterLanguage) {
    setLanguage(next);
    try { window.localStorage.setItem(STORAGE_KEY, next); } catch { /* private mode */ }
  }

  return (
    <section className="starter-messages" aria-label="Suggested messages">
      <div className="starter-head">
        <strong>Not sure what to write?</strong>
        <div role="group" aria-label="Language of suggestions">
          {STARTER_LANGUAGES.map((item) => (
            <button type="button" key={item.id} aria-pressed={language === item.id} onClick={() => choose(item.id)}>{item.label}</button>
          ))}
        </div>
      </div>
      <div className="starter-list">
        {STARTER_MESSAGES.map((item) => (
          <button type="button" key={item.en.title} title={item[language].text} onClick={() => onPick(item[language].text)}>{item[language].title}</button>
        ))}
      </div>
    </section>
  );
}
