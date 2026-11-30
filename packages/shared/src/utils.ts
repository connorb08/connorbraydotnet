// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- JSON round-trip preserves the shape of T.
export const DeepCopy = <T>(obj: object | T) => JSON.parse(JSON.stringify(obj)) as T;
