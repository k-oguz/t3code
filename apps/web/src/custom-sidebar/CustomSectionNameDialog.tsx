import { useEffect, useId, useState } from "react";
import { T, useGT } from "gt-react";
import { create } from "zustand";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../components/ui/dialog";

type SectionNameRequest = {
  readonly id: number;
  readonly mode: "create" | "rename";
  readonly initialName: string;
  readonly resolve: (name: string | null) => void;
};

let nextSectionNameRequestId = 0;

const useSectionNameRequest = create<{ request: SectionNameRequest | null }>(() => ({
  request: null,
}));

export function requestCustomSectionName(options: {
  readonly mode: "create" | "rename";
  readonly initialName?: string;
}): Promise<string | null> {
  useSectionNameRequest.getState().request?.resolve(null);
  const id = ++nextSectionNameRequestId;
  return new Promise((resolve) =>
    useSectionNameRequest.setState({
      request: {
        id,
        mode: options.mode,
        initialName: options.initialName ?? "",
        resolve,
      },
    }),
  );
}

function finish(name: string | null) {
  const request = useSectionNameRequest.getState().request;
  useSectionNameRequest.setState({ request: null });
  request?.resolve(name);
}

export function CustomSectionNameDialogHost() {
  const request = useSectionNameRequest((state) => state.request);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- resolves any pending dialog promise when the sidebar unmounts
  useEffect(() => () => finish(null), []);
  return request ? (
    <CustomSectionNameDialog
      key={request.id}
      mode={request.mode}
      initialName={request.initialName}
    />
  ) : null;
}

function CustomSectionNameDialog(props: {
  readonly mode: "create" | "rename";
  readonly initialName: string;
}) {
  const gt = useGT();
  const inputId = useId();
  const [name, setName] = useState(props.initialName);
  const trimmed = name.trim();

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) finish(null);
      }}
    >
      <DialogPopup className="sm:max-w-sm">
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            if (trimmed.length === 0) return;
            finish(trimmed);
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {props.mode === "create" ? <T>New section</T> : <T>Rename section</T>}
            </DialogTitle>
            <DialogDescription>
              {props.mode === "create" ? (
                <T>Group threads under a collapsible sidebar section.</T>
              ) : (
                <T>Update the display name for this sidebar section.</T>
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <div className="flex flex-col gap-2">
              <Label htmlFor={inputId}>
                <T>Section name</T>
              </Label>
              <Input
                id={inputId}
                autoFocus
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={gt("e.g. Later, Problems, UI")}
              />
            </div>
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => finish(null)}>
              <T>Cancel</T>
            </Button>
            <Button type="submit" disabled={trimmed.length === 0}>
              {props.mode === "create" ? <T>Create</T> : <T>Save</T>}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
