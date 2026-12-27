/** Gives the value to the first caller and forgets it. */
export const createOnce = <Value>(value?: Value): (() => undefined | Value) => {
  let left = value;
  return () => {
    const given = left;
    left = undefined;
    return given;
  };
};
