const assert = require('assert').strict;

const queue = [];
const suite = [];
let failures = 0;

global.describe = (name, fn) => {
  suite.push(name);
  fn();
  suite.pop();
};

global.it = (name, fn) => {
  const full = [...suite, name].join(' > ');
  queue.push({ full, fn });
};

global.it.each = (rows) => (title, fn) => {
  for (const row of rows) {
    const values = Array.isArray(row) ? row : [row];
    let rendered = title;
    for (const value of values) {
      rendered = rendered.replace('%s', String(value).slice(0, 40));
    }
    global.it(rendered, () => fn(...values));
  }
};

function expect(received) {
  const matchers = {
    toBe(expected) {
      assert.equal(received, expected);
    },
    toEqual(expected) {
      assert.deepEqual(received, expected);
    },
    toMatchObject(expected) {
      assertSubset(received, expected);
    },
    toContain(expected) {
      assert.ok(String(received).includes(expected), `expected ${received} to contain ${expected}`);
    },
    toHaveLength(expected) {
      assert.equal(received.length, expected);
    },
    toBeUndefined() {
      assert.equal(received, undefined);
    },
    toBeTruthy() {
      assert.ok(received);
    },
    toBeFalsy() {
      assert.ok(!received);
    },
    toBeGreaterThan(expected) {
      assert.ok(received > expected, `expected ${received} > ${expected}`);
    },
    toBeGreaterThanOrEqual(expected) {
      assert.ok(received >= expected, `expected ${received} >= ${expected}`);
    },
    toThrow(expected) {
      assert.throws(received, expected);
    },
    get resolves() {
      return {
        async toEqual(expected) {
          assert.deepEqual(await received, expected);
        },
        async toBe(expected) {
          assert.equal(await received, expected);
        },
      };
    },
  };
  return matchers;
}

function assertSubset(actual, expected) {
  if (Array.isArray(expected)) {
    assert.ok(Array.isArray(actual));
    expected.forEach((item, index) => assertSubset(actual[index], item));
    return;
  }
  if (expected && typeof expected === 'object') {
    for (const [key, value] of Object.entries(expected)) {
      assertSubset(actual?.[key], value);
    }
    return;
  }
  assert.equal(actual, expected);
}

global.expect = expect;

async function main() {
  const files = process.argv.slice(2);
  for (const file of files) {
    require(require('path').resolve(file));
  }
  for (const test of queue) {
    try {
      await test.fn();
      console.log(`PASS ${test.full}`);
    } catch (error) {
      failures += 1;
      console.error(`FAIL ${test.full}`);
      console.error(error);
    }
  }
  console.log(`\n${queue.length - failures} passed, ${failures} failed, ${queue.length} total`);
  process.exit(failures === 0 ? 0 : 1);
}

void main();
