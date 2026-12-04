import { Minus, Plus } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/Views/Components/Ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/Views/Components/Ui/input-group";

export function ClipNumberStepper({ label, value, min, max, step = 1, decimals = false, unit, disabled, testId, onCommit }: {
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step?: number;
  readonly decimals?: boolean;
  readonly unit?: string;
  readonly disabled: boolean;
  readonly testId?: string;
  readonly onCommit: (value: number) => void;
})
{
  const [text, setText] = useState(String(value));

  useEffect(() => setText(String(value)), [value]);

  const commit = (typed: number): void => {
    const next = decimals ? Math.round(typed * 100) / 100 : Math.round(typed);

    if (Number.isFinite(next) && next >= min && next <= max && next !== value) {
      onCommit(next);
    } else {
      setText(String(value));
    }
  };

  return (
    <label className="flex min-w-0 flex-col gap-1 text-[11px] text-muted-foreground">
      {label}
      <InputGroup className="h-7 w-28" data-disabled={disabled ? "true" : undefined}>
        <InputGroupAddon className="py-0">
          <Button aria-label={`${label} −`} className="size-6" disabled={disabled || value - step < min} size="icon" type="button" variant="ghost" onClick={() => commit(value - step)}>
            <Minus aria-hidden="true" className="size-3" />
          </Button>
        </InputGroupAddon>
        <InputGroupInput
          aria-label={label}
          className="h-7 px-0 text-center text-xs tabular-nums"
          data-testid={testId}
          disabled={disabled}
          inputMode={decimals ? "decimal" : "numeric"}
          value={text}
          onBlur={() => commit(Number(text))}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && commit(Number(text))}
        />
        {unit !== undefined && <span className="pr-0.5 text-[10px] text-muted-foreground">{unit}</span>}
        <InputGroupAddon align="inline-end" className="py-0">
          <Button aria-label={`${label} +`} className="size-6" disabled={disabled || value + step > max} size="icon" type="button" variant="ghost" onClick={() => commit(value + step)}>
            <Plus aria-hidden="true" className="size-3" />
          </Button>
        </InputGroupAddon>
      </InputGroup>
    </label>
  );
}
