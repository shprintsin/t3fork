import { useAtomValue } from "@effect/atom-react";
import { scopedProjectKey, scopeProjectRef } from "@t3tools/client-runtime/environment";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { ClipboardListIcon } from "lucide-react";

import { Button } from "../components/ui/button";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemDetail,
  MenuItemLabel,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "../components/ui/menu";
import { toastManager } from "../components/ui/toast";
import { useComposerDraftStore } from "../composerDraftStore";
import { useNewThreadHandler } from "../hooks/useHandleNewThread";
import { useProjects, useQuietThreadShell } from "../state/entities";
import { environmentSummaries } from "../state/presentation";
import { buildDraftThreadRouteParams, buildThreadRouteParams } from "../threadRoutes";
import { useManagerSessionStore } from "./managerSession";

/** Opens the session that reports on all the others, or drafts one in a project the user picks. */
export function ManagerSessionButton() {
  const gt = useGT();
  const navigate = useNavigate();
  const handleNewThread = useNewThreadHandler();
  const projects = useProjects().filter((project) => project.archivedAt == null);
  const environments = useAtomValue(environmentSummaries.identitiesAtom);
  const session = useManagerSessionStore((state) => state.session);
  const shell = useQuietThreadShell(session);
  const hasDraft = useComposerDraftStore(
    (state) => session !== null && state.draftThreadsByThreadKey[session.draftId] !== undefined,
  );

  const prompt = gt`You are the manager of my sessions. Report on all of them; do not work on their tasks yourself.

1. List every session with t3_thread_list, using allProjects: true and includeSubagents: false, and follow the cursor to the last page. If t3_environment_links lists other machines that answer, list theirs too by passing environmentId.
2. Where a session's status is not enough to know what it needs, read its last messages with t3_thread_read. Use t3_thread_search to find a session by topic.
3. Report in four groups, in this order: needs me, working, finished, idle. For each session give its link, its project, one line on where it stands, and the next step.

Do not send anything to another session on your own. Only after I tell you to in this chat, send the instruction with t3_thread_send, then report what you sent and to which session.`;

  const reopen = () => {
    if (session === null) return;
    if (shell !== null) {
      void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(session) });
    } else {
      void navigate({
        to: "/draft/$draftId",
        params: buildDraftThreadRouteParams(session.draftId),
      });
    }
  };

  const start = async (project: (typeof projects)[number]) => {
    const opened = await handleNewThread(scopeProjectRef(project.environmentId, project.id), {
      prompt,
    }).catch(() => null);
    if (opened === null) {
      toastManager.add({ type: "error", title: gt`Could not open the manager session` });
      return;
    }
    useManagerSessionStore.setState({
      session: { environmentId: project.environmentId, ...opened, named: false },
    });
  };

  return (
    <Menu>
      <MenuTrigger render={<Button size="xs" variant="ghost" />}>
        <ClipboardListIcon />
        {gt({ context: "session that oversees the others" })`Manager`}
      </MenuTrigger>
      <MenuPopup align="end" className="w-72">
        {shell !== null || hasDraft ? (
          <>
            <MenuItem onClick={reopen}>
              <MenuItemLabel>{gt`Open manager session`}</MenuItemLabel>
            </MenuItem>
            <MenuSeparator />
          </>
        ) : null}
        <MenuGroup>
          <MenuGroupLabel>{gt`Start a manager session in`}</MenuGroupLabel>
          {projects.map((project) => (
            <MenuItem
              key={scopedProjectKey(scopeProjectRef(project.environmentId, project.id))}
              onClick={() => void start(project)}
            >
              <MenuItemLabel dir="auto">{project.title}</MenuItemLabel>
              {environments.length > 1 ? (
                <MenuItemDetail>
                  {
                    environments.find(
                      ({ environmentId }) => environmentId === project.environmentId,
                    )?.label
                  }
                </MenuItemDetail>
              ) : null}
            </MenuItem>
          ))}
        </MenuGroup>
      </MenuPopup>
    </Menu>
  );
}
