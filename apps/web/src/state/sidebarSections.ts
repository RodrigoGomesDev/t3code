import * as Option from "effect/Option";
import { Atom } from "effect/reactivity";
import { shallow } from "zustand/shallow";

import { environmentServerConfigsAtom } from "./server";

/** `environmentId:projectId` of each project with a chosen sidebar section, to that section. */
export const sidebarSectionsAtom = Atom.make((get) => {
  const next = new Map<string, string>();
  for (const [environmentId, config] of get(environmentServerConfigsAtom)) {
    for (const [projectId, overrides] of Object.entries(config.settings.projectSettingsOverrides)) {
      const section = overrides.sidebarSection?.trim();
      if (section) next.set(`${environmentId}:${projectId}`, section);
    }
  }
  const previous = Option.getOrNull(get.self<ReadonlyMap<string, string>>());
  return previous !== null && shallow(previous, next) ? previous : next;
}).pipe(Atom.withLabel("web-sidebar-sections"));
