import { Monitor, Moon, Sun } from "lucide-react";
import { useLayoutEffect, useState } from "react";

const themes = { System: Monitor, Light: Sun, Dark: Moon };
type Theme = keyof typeof themes;

function preference(): Theme {
  try {
    const value = localStorage.getItem("finai.theme");
    if (value === "Light" || value === "Dark") return value;
  } catch {
    // Storage can be disabled in private browsing.
  }
  return "System";
}

export function ThemeSetting() {
  const [theme, setTheme] = useState(preference);
  useLayoutEffect(() => {
    document.documentElement.style.colorScheme =
      theme === "System" ? "light dark" : theme.toLowerCase();
  }, [theme]);
  function choose(value: Theme) {
    setTheme(value);
    try {
      localStorage.setItem("finai.theme", value);
    } catch {
      /* Keep the selection for this session. */
    }
  }
  return (
    <fieldset className="theme">
      <legend>Theme</legend>
      <div>
        {(Object.keys(themes) as Theme[]).map((value) => {
          const Icon = themes[value];
          return (
            <button
              key={value}
              aria-pressed={theme === value}
              onClick={() => choose(value)}
            >
              <Icon size={16} />
              {value}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
