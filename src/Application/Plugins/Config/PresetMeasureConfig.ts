export const PRESET_FAILURES_TO_REMEMBER: readonly RegExp[] = [
  /crashed or stopped responding/u,
  /refused the preset/u,
  /refused its state/u,
  /the preset belongs to another plugin/u,
  /cannot read the preset/u,
  /the preset file is too large/u,
  /has no audio output/u,
];
