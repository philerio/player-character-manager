import type { ComponentProps } from "react";
import { DataDiagnostics } from "./DataDiagnostics";
import { BackendStatus } from "./BackendStatus";
import { SaveDiagnostics } from "./SaveDiagnostics";

export function Diagnostics({
  characterId,
  saves,
}: {
  characterId: string;
  saves?: ComponentProps<typeof SaveDiagnostics>;
}) {
  return (
    <>
      <DataDiagnostics characterId={characterId} />
      <BackendStatus>
        {saves && <SaveDiagnostics key={characterId} {...saves} />}
      </BackendStatus>
    </>
  );
}
