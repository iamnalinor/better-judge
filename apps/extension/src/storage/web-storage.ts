type Save = (name: string, value: null | string, previous: null | string) => void;
export const createStorage = (items: Map<string, string>, save: Save): Storage => ({
  get length() {
    return items.size;
  },
  key: (index) => [...items.keys()][index] ?? null,
  clear: () => {
    for (const [name, previous] of items) {
      items.delete(name);
      save(name, null, previous);
    }
  },
  getItem: (key) => items.get(key) ?? null,
  removeItem: (key) => {
    const previous = items.get(key) ?? null;
    items.delete(key);
    save(key, null, previous);
  },
  setItem: (key, value) => {
    const previous = items.get(key) ?? null;
    items.set(key, value);
    save(key, value, previous);
  },
});

export const createMemoryStorage = (): Storage => createStorage(new Map(), () => undefined);
