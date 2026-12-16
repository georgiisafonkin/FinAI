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
  return (
    <div className="settings" ref={open ? menuRoot : null}>
      <button
        ref={trigger}
        aria-expanded={open}
        aria-controls="preferences"
        onClick={toggle}
      >
        <Settings /> Settings
      </button>
      <div id="preferences" hidden={!open}>
        <ThemeSetting />
      </div>
    </div>
  );
}
