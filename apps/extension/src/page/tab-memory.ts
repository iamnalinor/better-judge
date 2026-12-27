/**
`sessionStorage` of the judge page. With all cookies forbidden Chrome throws an error as soon as a
script touches it. Then the notes last as long as the page.
*/
const openTabMemory = (): Pick<Storage, "getItem" | "removeItem" | "setItem"> => {
  try {
    return sessionStorage;
  } catch {
    const items = new Map<string, string>();
    return {
      getItem: (key) => items.get(key) ?? null,
      removeItem: (key) => {
        items.delete(key);
      },
      setItem: (key, value) => {
        items.set(key, value);
      },
    };
  }
};

export const tabMemory = openTabMemory();
