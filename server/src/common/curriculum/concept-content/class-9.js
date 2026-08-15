"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CLASS_9_CONTENT = void 0;
/**
 * Class 9 (NCERT Ganita Manjari 2026–27) — chapter concept-learning content.
 * Eight chapters; chapterCode matches book order C9-CH01 … C9-CH08.
 */


exports.CLASS_9_CONTENT = {
  'C9-CH01-COORDINATE-GEOM': {
    hook: {
      ko: '두 점 사이의 거리를 구하는 데 자가 필요할까? 좌표만 있으면 직각삼각형이 답을 준다.',
      en: 'Need a ruler to find a distance? Coordinates + Pythagoras give the answer.',
    },
    concrete: {
      ko: 'A(2,3), B(5,7): Δx=3, Δy=4. 거리 = √(9+16) = 5. 같은 두 점 중점 = ((2+5)/2, (3+7)/2) = (3.5, 5).',
      en: 'A(2,3), B(5,7): Δx=3, Δy=4. Distance = √(9+16) = 5. Midpoint = (3.5, 5).',
    },
    pictorial: {
      ko: '두 점 사이 직선을 빗변으로 두고 가로(Δx) 세로(Δy) 직각삼각형. 거리 = 빗변 = √(Δx²+Δy²).',
      en: 'Treat the segment as the hypotenuse of a right triangle with legs Δx and Δy. Distance = √(Δx² + Δy²).',
    },
    abstract: {
      ko: '거리 d = √[(x₂−x₁)² + (y₂−y₁)²]. 중점 M = ((x₁+x₂)/2, (y₁+y₂)/2).',
      en: 'Distance d = √[(x₂−x₁)² + (y₂−y₁)²]. Midpoint M = average of coordinates.',
    },
    worked: {
      ko: 'A(2, 3), B(5, 7) 사이 거리.',
      en: 'Distance from A(2, 3) to B(5, 7).',
      steps: [
        { math: 'Δx = 3, Δy = 4', narrationKo: '차 계산.', narrationEn: 'Compute differences.' },
        { math: 'd = √(9 + 16) = √25 = 5', narrationKo: '피타고라스.', narrationEn: 'Pythagoras.' },
      ],
    },
    misconception: {
      wrongKo: '두 점 사이 거리 = |x₂ − x₁| + |y₂ − y₁|',
      wrongEn: 'Distance = |x₂ − x₁| + |y₂ − y₁|',
      whyKo: '맨해튼 거리(택시 거리)와 유클리드 거리 혼동.',
      whyEn: 'Manhattan vs Euclidean confusion.',
      correctKo: 'd = √[(Δx)² + (Δy)²]. 절댓값 합이 아닌 제곱합의 √.',
      correctEn: 'd = √[(Δx)² + (Δy)²]. Square first, then √.',
    },
    retrieval: {
      promptKo: '(0,0), (6, 8) 거리.',
      promptEn: 'Distance from (0,0) to (6, 8).',
      accept: ['10'],
      explainKo: '√(36+64) = 10.',
      explainEn: '√(36+64) = 10.',
    },
  },

  'C9-CH02-LINEAR-POLYNOMIALS': {
    hook: {
      ko: '택시 요금이 "기본 50 + km당 10"이면, 이동 거리 x 에 대한 요금은 어떤 식?',
      en: 'Taxi fare: base 50 + 10 per km. What expression gives fare for distance x?',
    },
    concrete: {
      ko: '요금 = 10x + 50. x=3이면 80. 표·그래프·식 모두 같은 관계를 말한다. 영점: 10x+50=0 ⇒ x=−5.',
      en: 'Fare = 10x + 50. At x=3 → 80. Table, graph, and expression say the same. Zero: 10x+50=0 ⇒ x=−5.',
    },
    pictorial: {
      ko: '일차식 ax+b 의 그래프는 직선. a는 기울기 느낌, b는 y절편. 표의 값들을 점으로 찍으면 한 직선.',
      en: 'Graph of ax+b is a straight line. a steers the slope; b is the y-intercept. Table points lie on one line.',
    },
    abstract: {
      ko: '일차 다항식: ax+b (a≠0). 영점: ax+b=0 ⇒ x=−b/a. 관계·패턴·그래프가 같은 생각을 다른 표현으로.',
      en: 'Linear polynomial: ax+b (a≠0). Zero: x=−b/a. Relationships, patterns, and graphs are alternate representations.',
    },
    worked: {
      ko: 'p(x)=2x−6 의 영점과 p(4).',
      en: 'Zero of p(x)=2x−6 and value p(4).',
      steps: [
        { math: '2x − 6 = 0 ⇒ x = 3', narrationKo: '영점.', narrationEn: 'Find the zero.' },
        { math: 'p(4) = 2·4 − 6 = 2', narrationKo: '대입 평가.', narrationEn: 'Evaluate.' },
      ],
    },
    misconception: {
      wrongKo: 'ax+b 의 영점은 항상 0.',
      wrongEn: 'The zero of ax+b is always 0.',
      whyKo: '영점과 상수항·원점을 혼동.',
      whyEn: 'Confused zero of the polynomial with the origin or constant term.',
      correctKo: '영점은 p(x)=0 을 푸는 x. ax+b=0 ⇒ x=−b/a.',
      correctEn: 'A zero is an x with p(x)=0. For ax+b, x=−b/a.',
    },
    retrieval: {
      promptKo: '3x − 12 = 0 의 해(영점).',
      promptEn: 'Zero of 3x − 12.',
      accept: ['4', 'x=4'],
      explainKo: 'x = 12/3 = 4.',
      explainEn: 'x = 12/3 = 4.',
    },
  },

  'C9-CH03-NUMBER-SYSTEMS': {
    hook: {
      ko: '수직선의 모든 점에 수가 존재할까? √2 는 그 빈 자리를 가리키는 첫 증거다.',
      en: 'Does every point on the number line have a number? √2 is the first witness to the gap.',
    },
    concrete: {
      ko: '√2 = 1.41421356… 끝없이 이어지고 패턴도 없음. 1/3 = 0.3333… 는 반복(순환). π = 3.14159…도 무리수. e 도.',
      en: '√2 = 1.41421356… never ends, never repeats. 1/3 = 0.3333… repeats (rational). π and e also irrational.',
    },
    pictorial: {
      ko: '수직선 위 √2 위치: 한 변 1 인 정사각형의 대각선 길이 = √2. 컴퍼스로 옮겨 정확히 표시 가능.',
      en: 'Locate √2: diagonal of a unit square has length √2; transfer with a compass to the number line.',
    },
    abstract: {
      ko: '실수 ℝ = ℚ ∪ (무리수). 무리수: 순환·종료하지 않는 소수 (예: √2, π).',
      en: 'ℝ = ℚ ∪ irrationals. Irrationals: non-terminating, non-repeating decimals (e.g. √2, π).',
    },
    worked: {
      ko: '√2 가 무리수임을 보이는 핵심 아이디어.',
      en: 'Key idea of √2\'s irrationality proof.',
      steps: [
        { math: '√2 = p/q (coprime), assume', narrationKo: '귀류법.', narrationEn: 'Proof by contradiction.' },
        { math: '2q² = p² ⇒ p even', narrationKo: 'p² 짝수 ⇒ p 짝수.', narrationEn: 'p² even ⇒ p even.' },
        { math: 'p=2k ⇒ q² = 2k² ⇒ q even', narrationKo: 'q 도 짝수.', narrationEn: 'q also even.' },
        { math: 'p, q coprime — contradiction', narrationKo: '귀류 완료.', narrationEn: 'Contradiction.' },
      ],
    },
    misconception: {
      wrongKo: '"π = 22/7" (정확)',
      wrongEn: '"π = 22/7" exactly',
      whyKo: '22/7 은 근사값일 뿐. π 는 무리수.',
      whyEn: '22/7 is an approximation; π is irrational.',
      correctKo: 'π 는 분수로 표기 불가; 22/7 은 0.04% 정확도의 근사.',
      correctEn: 'π has no fractional form; 22/7 is just a 0.04% approximation.',
    },
    retrieval: {
      promptKo: '√(16) 은 유리수인가 무리수인가?',
      promptEn: 'Is √16 rational or irrational?',
      accept: ['유리수', 'rational', '4'],
      explainKo: '√16 = 4, 유리수.',
      explainEn: '√16 = 4 — rational.',
    },
  },

  'C9-CH04-ALG-IDENTITIES': {
    hook: {
      ko: '(a+b)² = a²+2ab+b² — 늘 참인 등식. 넓이 그림으로 보면 왜인지 보인다.',
      en: '(a+b)² = a²+2ab+b² is always true. An area picture shows why.',
    },
    concrete: {
      ko: 'x² + 7x + 12: 합 7, 곱 12 ⇒ (3, 4). 인수분해 (x+3)(x+4). 검산 전개: x² + 7x + 12 ✓.',
      en: 'x² + 7x + 12: sum 7, product 12 ⇒ (3, 4). Factored as (x+3)(x+4). Verify by expansion.',
    },
    pictorial: {
      ko: '한 변 a+b 인 정사각형 = a² + b² + 두 직사각형 ab. 그래서 (a+b)² = a²+2ab+b².',
      en: 'Square of side a+b = a² + b² + two ab rectangles → (a+b)² = a²+2ab+b².',
    },
    abstract: {
      ko: '항등식: 모든 값에서 참. (a±b)² = a²±2ab+b², a²−b²=(a−b)(a+b). 전개 ↔ 인수분해는 양방향.',
      en: 'Identity: true for all values. (a±b)² = a²±2ab+b², a²−b²=(a−b)(a+b). Expand ↔ factor both ways.',
    },
    worked: {
      ko: '인수분해: x² + 7x + 12',
      en: 'Factor: x² + 7x + 12',
      steps: [
        { math: 'Sum 7, product 12 ⇒ (3, 4)', narrationKo: '두 수 찾기.', narrationEn: 'Find the pair.' },
        { math: '= (x + 3)(x + 4)', narrationKo: '인수 형태.', narrationEn: 'Factored form.' },
      ],
    },
    misconception: {
      wrongKo: '(a+b)² = a² + b²',
      wrongEn: '(a+b)² = a² + b²',
      whyKo: '가운뎃항 2ab 를 빠뜨림.',
      whyEn: 'Dropped the middle 2ab term.',
      correctKo: '(a+b)² = a² + 2ab + b².',
      correctEn: '(a+b)² = a² + 2ab + b².',
    },
    retrieval: {
      promptKo: '인수분해 x² − 5x + 6.',
      promptEn: 'Factor x² − 5x + 6.',
      accept: ['(x-2)(x-3)', '(x-3)(x-2)', '(x−2)(x−3)'],
      explainKo: '합 −5, 곱 6 ⇒ (−2, −3).',
      explainEn: 'Sum −5, product 6 ⇒ (−2, −3).',
    },
  },

  'C9-CH05-CIRCLES': {
    hook: {
      ko: '원 위 다른 곳에서 같은 호를 봐도 보이는 각은 항상 같다. 마법 같은 사실.',
      en: 'From different points on a circle the same arc spans the same angle — circle magic.',
    },
    concrete: {
      ko: '원 위 호 AB 가 있고, 호 밖 원주 위 어디서 보든 ∠APB = 같은 값. 중심각 ∠AOB 가 100° 면 모든 원주각 50°.',
      en: 'Arc AB on a circle. From any point P on the major arc, ∠APB = constant. If central ∠AOB = 100°, every inscribed angle = 50°.',
    },
    pictorial: {
      ko: '같은 호 → 다른 원주 점 → 같은 각도. 부채꼴 가운데 각의 절반.',
      en: 'Same arc, different vantage points on the circle, same inscribed angle = half the central angle.',
    },
    abstract: {
      ko: '같은 호 위의 원주각은 같다. 중심각 = 2 × 원주각 (같은 호).',
      en: 'Inscribed angles on the same arc are equal. Central angle = 2 × inscribed.',
    },
    worked: {
      ko: '한 호의 중심각이 100°. 원주각은?',
      en: 'Central angle 100° on an arc. Inscribed?',
      steps: [
        { math: 'Inscribed angle = 100°/2 = 50°', narrationKo: '중심각 절반.', narrationEn: 'Half the central.' },
      ],
    },
    misconception: {
      wrongKo: '원주각 = 중심각 (같은 호).',
      wrongEn: 'Inscribed angle = central angle (same arc).',
      whyKo: '관계가 단순 등식이라 가정.',
      whyEn: 'Assumed straightforward equality.',
      correctKo: '원주각 = 중심각의 절반. (같은 호 위에서)',
      correctEn: 'Inscribed = half the central — same arc.',
    },
    retrieval: {
      promptKo: '원주각 40° 의 중심각은?',
      promptEn: 'Inscribed angle 40°. Central?',
      accept: ['80', '80°'],
      explainKo: '두 배.',
      explainEn: 'Double.',
    },
  },

  'C9-CH06-MEASURING-SPACE': {
    hook: {
      ko: '높이를 모르고 세 변만 알 때 삼각형 넓이를 구할 수 있을까? 헤론의 공식이 답.',
      en: 'Know all three sides but not the height? Heron\'s formula gives the area.',
    },
    concrete: {
      ko: '세 변 13, 14, 15 인 삼각형: s = (13+14+15)/2 = 21, A = √[21·8·7·6] = √7056 = 84.',
      en: 'Triangle with sides 13, 14, 15: s = 21, A = √[21·8·7·6] = √7056 = 84.',
    },
    pictorial: {
      ko: '직각삼각형은 ½·밑·높이 로 간단. 비스듬한 삼각형도 헤론으로 — 높이를 못 구해도 OK.',
      en: 'Right triangles use ½·base·height. Oblique ones use Heron — no height needed.',
    },
    abstract: {
      ko: 's = (a+b+c)/2.  A = √[s(s−a)(s−b)(s−c)]. 둘레 = 변의 합.',
      en: 's = (a+b+c)/2.  A = √[s(s−a)(s−b)(s−c)]. Perimeter = sum of sides.',
    },
    worked: {
      ko: '변 3, 4, 5 삼각형 넓이.',
      en: 'Triangle with sides 3, 4, 5.',
      steps: [
        { math: 's = 6', narrationKo: '반둘레.', narrationEn: 'Semi-perimeter.' },
        { math: 'A = √[6·3·2·1] = √36 = 6', narrationKo: '공식.', narrationEn: 'Apply formula.' },
      ],
    },
    misconception: {
      wrongKo: 's = a + b + c (전둘레 사용).',
      wrongEn: 's = a + b + c (full perimeter).',
      whyKo: '반둘레가 아닌 전둘레를 사용.',
      whyEn: 'Used full perimeter instead of half.',
      correctKo: 's = (a+b+c)/2 — 반(semi)둘레.',
      correctEn: 's = (a+b+c)/2 — semi-perimeter.',
    },
    retrieval: {
      promptKo: '6,8,10 삼각형 넓이.',
      promptEn: 'Area of 6-8-10 triangle.',
      accept: ['24'],
      explainKo: '직각삼각형 ½·6·8 = 24, 또는 헤론.',
      explainEn: 'Right triangle: ½·6·8 = 24.',
    },
  },

  'C9-CH07-PROBABILITY': {
    hook: {
      ko: '동전을 던지면 앞이 나올까? "반반" — 그 직관을 수로 쓴 것이 확률이다.',
      en: 'Coin flip — heads or tails? "Fifty-fifty" written as a number is probability.',
    },
    concrete: {
      ko: '공정한 주사위: 6면 모두 동일. P(짝수) = 3/6 = 1/2. 카드 한 장: P(에이스) = 4/52 = 1/13.',
      en: 'Fair die: 6 equally likely faces. P(even)=3/6=1/2. One card: P(ace)=4/52=1/13.',
    },
    pictorial: {
      ko: '표본공간 = 가능한 모든 결과의 집합. 유리한 결과를 색칠한 조각 / 전체 조각.',
      en: 'Sample space = all possible outcomes. Favourable pieces / total pieces.',
    },
    abstract: {
      ko: '고전적 확률 P(E) = n(유리) / n(전체), 결과가 동일하게 가능할 때. 0 ≤ P ≤ 1.',
      en: 'Classical P(E) = n(favourable)/n(total) when outcomes are equally likely. 0 ≤ P ≤ 1.',
    },
    worked: {
      ko: '주사위에서 소수(2,3,5)가 나올 확률.',
      en: 'P(prime face) on a die.',
      steps: [
        { math: 'Favourable = {2,3,5}, total = 6', narrationKo: '세기.', narrationEn: 'Count.' },
        { math: 'P = 3/6 = 1/2', narrationKo: '비율.', narrationEn: 'Ratio.' },
      ],
    },
    misconception: {
      wrongKo: '앞이 다섯 번 나왔으니 다음은 반드시 뒤.',
      wrongEn: 'Five heads in a row ⇒ next must be tails.',
      whyKo: '독립 시행에서 과거가 미래를 "갚아 준다"고 생각 (도박사의 오류).',
      whyEn: 'Gambler\'s fallacy — past independent trials do not "owe" a future outcome.',
      correctKo: '공정 동전이면 매 시행 P(앞)=1/2. 과거와 독립.',
      correctEn: 'Fair coin: each toss still P(H)=1/2, independent of the past.',
    },
    retrieval: {
      promptKo: '공정 동전 한 번 P(앞).',
      promptEn: 'Fair coin once: P(heads)?',
      accept: ['1/2', '0.5', '50%'],
      explainKo: '유리 1, 전체 2.',
      explainEn: '1 favourable of 2.',
    },
  },

  'C9-CH08-SEQUENCES': {
    hook: {
      ko: '2, 5, 8, 11, … 다음에 오는 수는? 규칙을 찾으면 미래를 예측한다.',
      en: '2, 5, 8, 11, … what comes next? Find the rule, predict the future.',
    },
    concrete: {
      ko: '등차: 공차 d=3 ⇒ 다음 14. 일반항 aₙ = 2 + (n−1)·3. n=10이면 a₁₀=29.',
      en: 'AP with d=3 → next is 14. aₙ = 2+(n−1)·3. For n=10, a₁₀=29.',
    },
    pictorial: {
      ko: '등차는 수직선에서 같은 걸음. 등비는 매번 같은 배를 곱함 — 계단 vs 기하 성장.',
      en: 'AP: equal steps on the number line. GP: multiply by the same ratio each time — stairs vs geometric growth.',
    },
    abstract: {
      ko: '등차 aₙ = a+(n−1)d. 합 Sₙ = n/2 [2a+(n−1)d]. 등비 aₙ = arⁿ⁻¹.',
      en: 'AP: aₙ=a+(n−1)d; Sₙ=n/2[2a+(n−1)d]. GP: aₙ=arⁿ⁻¹.',
    },
    worked: {
      ko: '첫항 3, 공차 4인 등차의 5번째 항.',
      en: '5th term of AP with a=3, d=4.',
      steps: [
        { math: 'a₅ = 3 + (5−1)·4 = 19', narrationKo: '일반항.', narrationEn: 'nth-term formula.' },
      ],
    },
    misconception: {
      wrongKo: '등차와 등비를 같은 공식으로 취급.',
      wrongEn: 'Treating AP and GP with the same formula.',
      whyKo: '공차(더하기)와 공비(곱하기) 혼동.',
      whyEn: 'Confused common difference (add) with common ratio (multiply).',
      correctKo: '등차: 더하기 d. 등비: 곱하기 r. 공식을 먼저 고른다.',
      correctEn: 'AP adds d; GP multiplies by r. Choose the formula first.',
    },
    retrieval: {
      promptKo: '5, 8, 11, 14의 다음 항.',
      promptEn: 'Next term after 5, 8, 11, 14.',
      accept: ['17'],
      explainKo: '공차 3.',
      explainEn: 'Common difference 3.',
    },
  },
};
