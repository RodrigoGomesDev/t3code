import { useGT } from "gt-react";
import { useRef } from "react";

import { Input } from "../ui/input";
import { SettingsRow } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useUpdateScopedSettings,
} from "./useScopedSettings";

/** Kov fork: the sidebar header a project sits under, instead of its parent folder on disk. */
export function SidebarSectionSettings() {
  const gt = useGT();
  const settings = useScopedSettings();
  const { targets } = useSettingsScope();
  const scopeKey = targets.map((target) => `${target.environmentId}:${target.projectId}`).join(",");
  const edited = useRef(false);
  const updateSettings = useUpdateScopedSettings();
  const mixed = useScopedSettingsMixed(["sidebarSection"]);

  return (
    <SettingsRow
      serverScoped
      settingKeys={["sidebarSection"]}
      title={gt`Sidebar section`}
      description={gt`The header this project sits under in the sidebar. A name shared with a folder joins it. Empty uses the folder that holds the project.`}
      control={
        <Input
          key={`${scopeKey}:${mixed}:${settings.sidebarSection}`}
          className="w-56"
          size="sm"
          aria-label={gt`Sidebar section`}
          defaultValue={mixed ? "" : settings.sidebarSection}
          placeholder={mixed ? gt`Mixed` : gt`Folder on disk`}
          onChange={() => {
            edited.current = true;
          }}
          onBlur={(event) => {
            const value = event.target.value.trim();
            if (edited.current && (mixed || value !== settings.sidebarSection))
              updateSettings({ sidebarSection: value });
            edited.current = false;
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
      }
    />
  );
}
