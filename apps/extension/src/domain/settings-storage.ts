/** The part of the browser that keeps the choices of the user. */
export type SettingsStorage = {
  readonly storage: {
    readonly local: {
      readonly get: (key: string) => Promise<Record<string, unknown>>;
      readonly set: (items: Record<string, unknown>) => Promise<void>;
    };
  };
};
