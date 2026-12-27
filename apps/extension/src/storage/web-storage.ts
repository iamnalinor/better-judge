type Save = (name: string, value: null | string) => void;
export const createStorage = (items: Map<string, string>, save: Save): Storage => ({
  get length() {
    return items.size;
  },
  key: (index) => [...items.keys()][index] ?? null,
  clear: () => {
    for (const name of items.keys()) {
      items.delete(name);
      save(name, null);
    }
  },
  getItem: (key) => items.get(key) ?? null,
  removeItem: (key) => {
    items.delete(key);
    save(key, null);
  },
  setItem: (key, value) => {
    items.set(key, value);
    save(key, value);
  },
});

export const createMemoryStorage = (): Storage => createStorage(new Map(), () => undefined);
