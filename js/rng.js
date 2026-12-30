// 파이썬 random.Random(정수 시드)과 같은 난수열 (MT19937, CPython 3.12 기준).
// 검사용 파이썬 프로그램의 손패와 한 장까지 같게 만들기 위해 쓴다.
export class PyRandom {
  /** @param {number|string|bigint} seed 0 이상의 정수 (2^53보다 크면 문자열로) */
  constructor(seed) {
    let s = BigInt(seed);
    if (s < 0n) s = -s;
    const key = [];
    do { key.push(Number(s & 0xffffffffn)); s >>= 32n; } while (s > 0n);
    this.mt = new Uint32Array(624);
    this.i = 624;
    this._initByArray(key);
  }

  _initByArray(key) {
    const mt = this.mt;
    mt[0] = 19650218;
    for (let i = 1; i < 624; i++) {
      const x = mt[i - 1] ^ (mt[i - 1] >>> 30);
      mt[i] = Math.imul(1812433253, x) + i;
    }
    let i = 1, j = 0;
    for (let k = Math.max(624, key.length); k; k--) {
      const x = mt[i - 1] ^ (mt[i - 1] >>> 30);
      mt[i] = (mt[i] ^ Math.imul(x, 1664525)) + key[j] + j;
      if (++i >= 624) { mt[0] = mt[623]; i = 1; }
      if (++j >= key.length) j = 0;
    }
    for (let k = 623; k; k--) {
      const x = mt[i - 1] ^ (mt[i - 1] >>> 30);
      mt[i] = (mt[i] ^ Math.imul(x, 1566083941)) - i;
      if (++i >= 624) { mt[0] = mt[623]; i = 1; }
    }
    mt[0] = 0x80000000;
  }

  _u32() {
    const mt = this.mt;
    if (this.i >= 624) {
      for (let k = 0; k < 624; k++) {
        const y = (mt[k] & 0x80000000) | (mt[(k + 1) % 624] & 0x7fffffff);
        mt[k] = mt[(k + 397) % 624] ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0);
      }
      this.i = 0;
    }
    let y = mt[this.i++];
    y ^= y >>> 11;
    y ^= (y << 7) & 0x9d2c5680;
    y ^= (y << 15) & 0xefc60000;
    y ^= y >>> 18;
    return y >>> 0;
  }

  /** random(): [0, 1) */
  random() {
    const a = this._u32() >>> 5, b = this._u32() >>> 6;
    return (a * 67108864 + b) / 9007199254740992;
  }

  /** _randbelow(n): n이 1이어도 파이썬처럼 난수를 쓴다 */
  below(n) {
    const bits = 32 - Math.clz32(n);
    let r;
    do { r = this._u32() >>> (32 - bits); } while (r >= n);
    return r;
  }

  /** randrange(lo, hi) */
  range(lo, hi) { return lo + this.below(hi - lo); }

  shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = this.below(i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
  }
}
