import { seededNumber } from "./seeded-number.ts";

const lines = (...source: readonly string[]): string => `${source.join("\n")}\n`;
export const V1: string = lines(
  "#include <stdio.h>",
  "",
  "int main(void)",
  "{",
  "    int a, b;",
  '    scanf("%d %d", &a, &b);',
  '    printf("%d %d\\n", a / b, a % b);',
  "    return 0;",
  "}",
);
export const V2: string = lines(
  "#include <stdio.h>",
  "",
  "int main(void)",
  "{",
  "    long long a, b, q;",
  '    scanf("%lld %lld", &a, &b);',
  "    q = a / b;",
  "    r = a % b;",
  '    printf("%lld %lld\\n", q, r);',
  "    return 0;",
  "}",
);
export const V3: string = lines(
  "#include <stdio.h>",
  "",
  "int main(void)",
  "{",
  "    long long a, b, q, r;",
  '    scanf("%lld %lld", &a, &b);',
  "    q = a / b;",
  "    r = a % b;",
  '    printf("%lld %lld\\n", q, r);',
  "    return 0;",
  "}",
);
export const CODE_SUM: string = lines(
  "#include <stdio.h>",
  "",
  "int main(void)",
  "{",
  "    unsigned long long n;",
  "    int s = 0;",
  '    scanf("%llu", &n);',
  "    while (n > 0) {",
  "        s += n % 10;",
  "        n /= 10;",
  "    }",
  '    printf("%d\\n", s);',
  "    return 0;",
  "}",
);
export const CODE_SWAP: string = lines(
  "#include <stdio.h>",
  "",
  "int main(void)",
  "{",
  "    int a, b;",
  '    scanf("%d %d", &a, &b);',
  "    a = a ^ b;",
  "    b = a ^ b;",
  "    a = a ^ b;",
  '    printf("%d %d\\n", a, b);',
  "    return 0;",
  "}",
);
export const CODE_MUL: string = lines(
  "#include <stdio.h>",
  "",
  "int main(void)",
  "{",
  "    unsigned int x, k;",
  '    scanf("%u %u", &x, &k);',
  '    printf("%u\\n", x % 4294967296 * k);',
  "    return 0;",
  "}",
);
export const T13: readonly string[] = [
  "17 5",
  "7 -3",
  "999999999 -1",
  "-10 5",
  "1000000000 7",
  "-1000000000 7",
  "0 5",
  "-7 -3",
  "-17 5",
  "-1 1000000000",
  "123456789 -1000",
  "-999999999 999999998",
];
const SURNAMES = [
  ["Абрамов", "Абрамова"],
  ["Белов", "Белова"],
  ["Власов", "Власова"],
  ["Гусев", "Гусева"],
  ["Дьяков", "Дьякова"],
  ["Ершов", "Ершова"],
  ["Жуков", "Жукова"],
  ["Орлов", "Орлова"],
  ["Савин", "Савина"],
  ["Титов", "Титова"],
  ["Юдин", "Юдина"],
  ["Зайцев", "Зайцева"],
  ["Ильин", "Ильина"],
  ["Калинин", "Калинина"],
  ["Лебедев", "Лебедева"],
  ["Морозов", "Морозова"],
  ["Новиков", "Новикова"],
  ["Попов", "Попова"],
  ["Романов", "Романова"],
  ["Соколов", "Соколова"],
  ["Тарасов", "Тарасова"],
  ["Фёдоров", "Фёдорова"],
  ["Чернов", "Чернова"],
  ["Щукин", "Щукина"],
  ["Яковлев", "Яковлева"],
  ["Борисов", "Борисова"],
  ["Григорьев", "Григорьева"],
  ["Егоров", "Егорова"],
  ["Киселёв", "Киселёва"],
  ["Макаров", "Макарова"],
  ["Никитин", "Никитина"],
  ["Осипов", "Осипова"],
  ["Павлов", "Павлова"],
  ["Семёнов", "Семёнова"],
  ["Уваров", "Уварова"],
  ["Филиппов", "Филиппова"],
  ["Хохлов", "Хохлова"],
  ["Цветков", "Цветкова"],
  ["Шилов", "Шилова"],
  ["Ширяев", "Ширяева"],
] as const;
const INITIALS = "АБВГДЕИКЛМНОПРСТ";
const collectNames = (): readonly string[] => {
  const names = new Set<string>();
  const random = seededNumber(5);
  let index = 0;
  while (names.size < 160) {
    const pair = SURNAMES[index % SURNAMES.length];
    index += 1;
    const surname = pair?.[random(2)] ?? "";
    names.add(
      `${surname} ${INITIALS.charAt(random(INITIALS.length))}.${INITIALS.charAt(random(INITIALS.length))}.`,
    );
  }
  return [...names];
};

export const participantNames: readonly string[] = collectNames();
export const C_TEMPLATE: string = lines(
  "#include <stdio.h>",
  "",
  "int main(void)",
  "{",
  " ".repeat(4),
  "    return 0;",
  "}",
);
