import { useLanguage } from "../../shared/language";
import type { Ref } from "react";
import { Settings } from "lucide-react";
import { ThemeSetting } from "./ThemeSetting";

interface Props {
  open: boolean;
  menuRoot: Ref<HTMLDivElement>;
  trigger: Ref<HTMLButtonElement>;
  toggle: () => void;
}

export function SettingsMenu({ open, menuRoot, trigger, toggle }: Props) {
  const { t, language, choose } = useLanguage();
  return (
    <div className="settings" ref={open ? menuRoot : null}>
      <button
        ref={trigger}
        aria-expanded={open}
        aria-controls="preferences"
        onClick={toggle}
      >
        <Settings /> {t("Settings")}
      </button>
      <div id="preferences" hidden={!open}>
        <ThemeSetting />
        <fieldset className="theme">
          <legend>{t("Language")}</legend>
          <div>
            {(["en", "ru"] as const).map((value) => (
              <button
                key={value}
                lang={value}
                aria-pressed={language === value}
                onClick={() => choose(value)}
              >
                {value === "en" ? "English (EN)" : "Русский (RU)"}
              </button>
            ))}
          </div>
        </fieldset>
      </div>
    </div>
  );
}
