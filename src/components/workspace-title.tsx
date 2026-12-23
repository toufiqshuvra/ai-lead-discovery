"use client";

import { useEffect } from "react";

export function WorkspaceTitle({ workspaceName }: { workspaceName?: string }) {
  useEffect(() => {
    document.title = workspaceName ? `${workspaceName} | Signal Desk` : "Signal Desk";
    return () => {
      document.title = "Signal Desk";
    };
  }, [workspaceName]);

  return null;
}
