import { type FormEvent, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/Views/Components/Ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/Views/Components/Ui/dialog";
import { Field, FieldError, FieldLabel } from "@/Views/Components/Ui/field";
import { Input } from "@/Views/Components/Ui/input";
import type { SongNameDialogProps } from "@/Views/Models/Song/Interfaces/SongNameDialogProps";

export function SongNameDialog({ song, onClose, onRename }: SongNameDialogProps)
{
  const { t } = useTranslation("home");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setName(song?.name ?? "");
    setError(null);
  }, [song]);

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();

    if (song === null) {
      return;
    }

    const problem = onRename(song.id, name);

    if (problem === null) {
      onClose();

      return;
    }

    setError(problem);
  };

  return (
    <Dialog open={song !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md" data-testid="song-name-dialog">
        <form className="flex flex-col gap-4" onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{t("songs.renameTitle")}</DialogTitle>
            <DialogDescription>{t("songs.renameDescription")}</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="song-name-input">{t("songs.name")}</FieldLabel>
            <Input autoFocus data-testid="song-name-input" id="song-name-input" maxLength={128} value={name} onChange={(event) => setName(event.target.value)} />
            {error !== null && <FieldError data-testid="song-name-error">{error}</FieldError>}
          </Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("songs.cancel")}
            </Button>
            <Button data-testid="song-name-save" type="submit">
              {t("songs.rename")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
