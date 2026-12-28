import type { Language } from './trace';

/** A small broken program, and where a person would say it goes wrong. */
export interface PracticeBug {
  slug: string;
  title: string;
  language: Language;
  level: 'first' | 'middle' | 'hard';
  /** What the person sees, without giving the cause away. */
  symptom: string;
  source: string;
  expected: string[];
  /** What it prints as written, short enough for a heading. */
  printed: string;
  /** The step to find: the first step on this line where the test holds. */
  answer: { line: number; at?: { name: string; text: string }; why: string };
  fixed: string;
}

export const PRACTICE: PracticeBug[] = [
  {
    slug: 'cart-total',
    title: 'The cart total is 122835',
    language: 'javascript',
    level: 'first',
    symptom: 'Three items cost 12, 28 and 35. The total should be 75.',
    source: `function total(items) {
  let sum = 0;
  for (const item of items) {
    sum = sum + item.price;
  }
  return sum;
}

const cart = [
  { name: "Tea", price: 12 },
  { name: "Mug", price: "28" },
  { name: "Tin", price: 35 },
];
console.log(total(cart));
`,
    printed: '122835',
    expected: ['75'],
    answer: {
      line: 4,
      at: { name: 'sum', text: '"1228"' },
      why: 'The price of the mug is text, not a number. Adding text to a number joins them, so sum turns into text here.',
    },
    fixed: `function total(items) {
  let sum = 0;
  for (const item of items) {
    sum = sum + Number(item.price);
  }
  return sum;
}

const cart = [
  { name: "Tea", price: 12 },
  { name: "Mug", price: "28" },
  { name: "Tin", price: 35 },
];
console.log(total(cart));
`,
  },
  {
    slug: 'average-of-nothing',
    title: 'The average temperature is NaN',
    language: 'javascript',
    level: 'first',
    symptom: 'Four readings average 20, but it prints NaN.',
    source: `const readings = [18, 21, 19, 22];

let sum = 0;
for (let i = 0; i <= readings.length; i++) {
  sum += readings[i];
}
console.log(sum / readings.length);
`,
    printed: 'NaN',
    expected: ['20'],
    answer: {
      line: 5,
      at: { name: 'sum', text: 'NaN' },
      why: 'The loop runs once too often. There is no fifth reading, and adding nothing to a number gives NaN.',
    },
    fixed: `const readings = [18, 21, 19, 22];

let sum = 0;
for (let i = 0; i < readings.length; i++) {
  sum += readings[i];
}
console.log(sum / readings.length);
`,
  },
  {
    slug: 'high-scores',
    title: 'The best score is 95, not 110',
    language: 'javascript',
    level: 'first',
    symptom: 'The highest score should come out on top.',
    source: `const scores = [95, 8, 110, 42];
scores.sort();
scores.reverse();
console.log("Best:", scores[0]);
`,
    printed: 'Best: 95',
    expected: ['Best: 110'],
    answer: {
      line: 2,
      why: 'sort() compares numbers as text unless you tell it how, so 110 comes before 42.',
    },
    fixed: `const scores = [95, 8, 110, 42];
scores.sort((a, b) => a - b);
scores.reverse();
console.log("Best:", scores[0]);
`,
  },
  {
    slug: 'free-shipping',
    title: 'Free shipping costs 5',
    language: 'javascript',
    level: 'middle',
    symptom: 'This order has free shipping, so the total should be 40.',
    source: `function shippingFor(order) {
  if (order.shipping) {
    return order.shipping;
  }
  return 5;
}

const order = { items: 40, shipping: 0 };
const total = order.items + shippingFor(order);
console.log(total);
`,
    printed: '45',
    expected: ['40'],
    answer: {
      line: 2,
      why: 'The test asks whether shipping is truthy, and 0 is not. A price of 0 is treated as if no price was set.',
    },
    fixed: `function shippingFor(order) {
  if (order.shipping !== undefined) {
    return order.shipping;
  }
  return 5;
}

const order = { items: 40, shipping: 0 };
const total = order.items + shippingFor(order);
console.log(total);
`,
  },
  {
    slug: 'draft-copy',
    title: 'Editing the draft changes the original',
    language: 'javascript',
    level: 'middle',
    symptom: 'The saved title should stay "Trip".',
    source: `const saved = { title: "Trip", days: 3 };
const draft = saved;
draft.title = "Trip to Lisbon";
console.log(saved.title);
`,
    printed: 'Trip to Lisbon',
    expected: ['Trip'],
    answer: {
      line: 3,
      why: 'draft and saved are two names for one object, so both change on this line.',
    },
    fixed: `const saved = { title: "Trip", days: 3 };
const draft = { ...saved };
draft.title = "Trip to Lisbon";
console.log(saved.title);
`,
  },
  {
    slug: 'missing-user',
    title: 'Hello, undefined',
    language: 'javascript',
    level: 'middle',
    symptom: 'It should greet Ana by name.',
    source: `const loadUser = async (id) => {
  return { id, name: "Ana" };
};

const user = loadUser(7);
console.log("Hello, " + user.name);
`,
    printed: 'Hello, undefined',
    expected: ['Hello, Ana'],
    answer: {
      line: 5,
      why: 'loadUser is async, so without await the variable holds a promise and not the user.',
    },
    fixed: `const loadUser = async (id) => {
  return { id, name: "Ana" };
};

const user = await loadUser(7);
console.log("Hello, " + user.name);
`,
  },
  {
    slug: 'coldest-night',
    title: 'The warmest night is 0 degrees',
    language: 'javascript',
    level: 'middle',
    symptom: 'Every night was below zero. The warmest was -3.',
    source: `const nights = [-8, -3, -12];

let warmest = 0;
for (const night of nights) {
  if (night > warmest) {
    warmest = night;
  }
}
console.log(warmest);
`,
    printed: '0',
    expected: ['-3'],
    answer: {
      line: 3,
      why: 'Starting at 0 means no night below zero can ever win. The start should be the first night.',
    },
    fixed: `const nights = [-8, -3, -12];

let warmest = nights[0];
for (const night of nights) {
  if (night > warmest) {
    warmest = night;
  }
}
console.log(warmest);
`,
  },
  {
    slug: 'shared-basket',
    title: "Ben's basket has Ana's apples",
    language: 'python',
    level: 'middle',
    symptom: 'Each person should get a basket of their own.',
    source: `def add(item, basket=[]):
    basket.append(item)
    return basket

ana = add("apples")
ben = add("bread")
print(ben)
`,
    printed: "['apples', 'bread']",
    expected: ["['bread']"],
    answer: {
      line: 2,
      at: { name: 'basket', text: "['apples', 'bread']" },
      why: 'The default list is made once, when the function is defined. The second call gets the same list as the first.',
    },
    fixed: `def add(item, basket=None):
    basket = [] if basket is None else basket
    basket.append(item)
    return basket

ana = add("apples")
ben = add("bread")
print(ben)
`,
  },
  {
    slug: 'sorted-names',
    title: 'The guest list vanished',
    language: 'python',
    level: 'first',
    symptom: 'It should print the first guest in the alphabet, Ada.',
    source: `guests = ["Mia", "Ada", "Zoe"]
guests = guests.sort()
print(guests[0])
`,
    printed: 'An error',
    expected: ['Ada'],
    answer: {
      line: 2,
      why: 'sort() changes the list and gives back None. Storing that result throws the list away.',
    },
    fixed: `guests = ["Mia", "Ada", "Zoe"]
guests = sorted(guests)
print(guests[0])
`,
  },
  {
    slug: 'even-numbers',
    title: 'One even number survives',
    language: 'python',
    level: 'hard',
    symptom: 'All even numbers should be gone, leaving [1, 5].',
    source: `numbers = [1, 2, 4, 5]
for n in numbers:
    if n % 2 == 0:
        numbers.remove(n)
print(numbers)
`,
    printed: '[1, 4, 5]',
    expected: ['[1, 5]'],
    answer: {
      line: 4,
      why: 'Removing an item moves the rest up by one while the loop is still counting, so the next number is skipped.',
    },
    fixed: `numbers = [1, 2, 4, 5]
numbers = [n for n in numbers if n % 2 != 0]
print(numbers)
`,
  },
  {
    slug: 'exact-change',
    title: 'Ten dimes are not a dollar',
    language: 'python',
    level: 'middle',
    symptom: 'Ten times 0.1 should make exactly 1.',
    source: `jar = 0
for coin in range(10):
    jar += 0.1

if jar == 1:
    print("A full dollar")
else:
    print("Not a dollar:", jar)
`,
    printed: 'Not a dollar: 0.9999999999999999',
    expected: ['A full dollar'],
    answer: {
      line: 3,
      at: { name: 'jar', text: '0.30000000000000004' },
      why: '0.1 has no exact form in binary, so small errors add up. Count money in whole cents.',
    },
    fixed: `jar = 0
for coin in range(10):
    jar += 10

if jar == 100:
    print("A full dollar")
else:
    print("Not a dollar:", jar)
`,
  },
  {
    slug: 'countdown',
    title: 'The countdown never ends',
    language: 'python',
    level: 'first',
    symptom: 'It should count 3, 2, 1 and then print Go.',
    source: `count = 3
while count > 0:
    print(count)
    count - 1
print("Go")
`,
    printed: '3 3 3 3 3 …',
    expected: ['3', '2', '1', 'Go'],
    answer: {
      line: 4,
      why: 'This works out count - 1 and then drops the answer. count is still 3, so the loop never ends.',
    },
    fixed: `count = 3
while count > 0:
    print(count)
    count = count - 1
print("Go")
`,
  },
  {
    slug: 'leap-year',
    title: '1900 was not a leap year',
    language: 'python',
    level: 'hard',
    symptom: '1900 should be False and 2000 should be True.',
    source: `def is_leap(year):
    return year % 4 == 0 or year % 400 == 0 and year % 100 != 0

print(is_leap(1900), is_leap(2000))
`,
    printed: 'True True',
    expected: ['False True'],
    answer: {
      line: 2,
      why: 'Python reads "and" before "or", so any year that divides by 4 passes before the century rule is checked.',
    },
    fixed: `def is_leap(year):
    return year % 400 == 0 or (year % 4 == 0 and year % 100 != 0)

print(is_leap(1900), is_leap(2000))
`,
  },
];

export const practiceBySlug = (slug: string) => PRACTICE.find((bug) => bug.slug === slug);
