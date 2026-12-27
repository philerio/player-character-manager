// Regenerate both travel strips with node scripts/travel-sprites.mjs.
// Same 32 px cells, step sequence, class order and ground anchor as PartySprite.
// Each letter in a stamp paints one pixel. A dot keeps the layer underneath.
import sharp from "sharp";
import { fileURLToPath } from "node:url";
const asset = (name) =>
  fileURLToPath(
    new URL("../src/assets/world/" + name + ".png", import.meta.url),
  );
const read = (name) =>
  sharp(asset(name)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const [party, cleric, bard, vertical] = await Promise.all(
  ["party-six", "cleric", "bard", "vertical-walk"].map(read),
);
const ink = {
  k: "21161f",
  d: "3c2122",
  m: "66352b",
  b: "8b4831",
  c: "ba633a",
  h: "e99a57",
  n: "713a1a",
  w: "a75d29",
  t: "db8840",
  y: "f4bd61",
  a: "ffe697",
  l: "282031",
  s: "504251",
  g: "92818a",
  p: "d1ad7d",
  e: "ebcf9d",
  i: "fff1c6",
  f: "fffce4",
  v: "541931",
  r: "952033",
  u: "dd3a39",
  o: "ff8050",
  q: "14344b",
  j: "206282",
  x: "459fba",
  z: "94e1e1",
};
const palette = Object.fromEntries(
  Object.entries(ink).map(([k, v]) => [k, Buffer.from(v + "ff", "hex")]),
);
function draw(buf, stride, x0, y0, mode, role, dir, step) {
  const back = dir === "north",
    front = dir === "south",
    idle = dir === "idle";
  const side = !back && !front,
    phase = idle ? 0 : step - 1,
    bounce = idle ? step : step === 1 ? 1 : 0;
  function put(x, y, col) {
    if (x < 0 || y < 0 || x >= 32 || y >= 32 || col === ".") return;
    const offset = ((y + y0) * stride + x0 + (dir === "left" ? 31 - x : x)) * 4;
    (palette[col] ?? col).copy(buf, offset);
  }
  function stamp(x, y, ...rows) {
    rows.forEach((r, j) =>
      [...r].forEach((color, i) => put(x + i, y + j, color)),
    );
  }
  function rider(cx, top, size) {
    const atlas = !side
      ? vertical
      : role === 6
        ? bard
        : role === 3
          ? cleric
          : party;
    const col = idle ? step : side ? 2 + step : back ? 3 + step : step;
    const row = atlas === bard || atlas === cleric ? 0 : role;
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const sx = Math.floor(((x + 0.5) * 20) / size) + 6 + col * 32;
        const sy = Math.floor(((y + 0.5) * 20) / size) + 3 + row * 32;
        const px = (sy * atlas.info.width + sx) * 4;
        if (atlas.data[px + 3] > 90)
          put(
            cx + x - Math.floor(size / 2),
            top + y,
            atlas.data.subarray(px, px + 4),
          );
      }
  }
  if (mode === "Sail") {
    const y = 1 + bounce,
      flag = idle ? step : step % 2;
    stamp(
      1,
      26,
      "....qqqqqqqqqqqqqqqqqqqqq.....",
      "..qjxzzzzzzzzzzzzzzzzxzxxjq...",
      ".jxzzffzzxjjjxxxxjxxzzffzxjj..",
      "..qjjxxzxxxxzzzzzxxjjjxjjq....",
      "......qqjjjjjjjjjjjjqq........",
    );
    if (!idle) stamp(phase + 1, 27, "zzffzz.....", "..xx..fffz", ".....jjj..");
    for (let i = 1; i < 23; i++) stamp(14, y + i, "ktk");
    stamp(
      14,
      y,
      ".k.........",
      "kykkkkkkkk.",
      "ktkuuurrrk.",
      "ktkrrrvvk..",
      flag ? "ktkvvkkrrk." : "ktkvvkkkkrk",
      flag ? "ktkkk..kkk." : "ktkkk...kkk",
    );
    if (side) {
      stamp(
        4,
        y + 5,
        "...kkkkkkkkkkkkk......",
        "....kiiiiiiiiik.k.....",
        "...kiifffffffik.kk....",
        "..kiiffffffffik.kyk...",
        "..kiiffffrfffik.kik...",
        "..kiifffrrrffek.kiik..",
        "..kiiffffrfffek.kiik..",
        "..kiiifffrffiek.kiiik.",
        "...keiiiffiiepk.keiik.",
        "...kpeiiiiiiepk.kpeik.",
        "....kpppeeeeppk.kpeik.",
        "....kkkkkkkkkkk.kkppk.",
        "...k...k..ktk..k..kkk.",
        "..k....k..ktk.k.....k.",
      );
      stamp(
        1,
        y + 17,
        "...kkk......ktk...........kk..",
        "..ktyyk.....ktk.........kkykk.",
        ".kwwwwkkkkkkktkkkkkkkkkkaywk..",
        "kktttyyyyyyayyyyyyyyyyttwwk...",
        ".kdwnnwnnwnnnwnnwnnnwnnnbk....",
        "..kbwtwttwtttwtwtwttwwwmk.....",
        "...kmbwwwwwwwwwwwwwwmbdk......",
        "....kddmmmmmmmmmmmmmddk.......",
        ".....kkkkkkkkkkkkkkkkk........",
      );
    } else {
      stamp(
        6,
        y + 5,
        ".kkkkkkkkkkkkkkkkkk.",
        "..kifffffffffffiik..",
        "..kiiffffffffffiek..",
        "..kiiffffrfffffiek..",
        ".kiiifffrrrffffiepk.",
        ".kiiiffrrrrrfffiepk.",
        ".kiiiffffrfffffiepk.",
        ".kiiiffffrfffffiepk.",
        ".kpiiiffffffffieepk.",
        "..kpeiiiiiiiiieppk..",
        "..kpppeeeeeeeepppk..",
        "..kkkkkkkkkkkkkkkk..",
        "..k..k..ktk...k..k..",
      );
      if (back)
        stamp(
          6,
          y + 16,
          "...kkkkkkkkkkkkkk...",
          "..ktyyyyyyyyyyyywk..",
          "..kwnnwwwnnwwwnnwk..",
          ".kttttyyyyyyyytttwk.",
          ".kwqqkwqqkwqqkwqqnk.",
          ".kwxxkwxxkwxxkwxxnk.",
          "..kwwwwwwwwwwwwwnk..",
          "...kmmmmktkmmmmmk...",
          "....kdddknkddddk....",
          ".....kkkkkkkkkk.....",
        );
      else
        stamp(
          6,
          y + 16,
          "..kk....ktk.....kk..",
          "..ktkkkkkykkkkkktk..",
          "..ktyytyyayyyytywk..",
          "...knwwwwywwwwwmk...",
          "...kbwtttytttwmmk...",
          "....kbwwwywwwmmk....",
          ".....kbwwtwwmmk.....",
          "......kbwtwmmk......",
          ".......kbtmdk.......",
          "........ktdk........",
          ".........kk.........",
        );
    }
    stamp(8 + phase, y + 25, "zxzz.....zz..fzx", "..xxxzzfzxzxx...");
    return;
  }
  function leg(x, y, p, far = false) {
    stamp(x, y, far ? "kmdk" : "kbck", far ? "kmdk" : "kcbk", "kmdk");
    stamp(
      x + p,
      y + 3,
      far ? "kdk" : "kbk",
      far ? "kdk" : "kek",
      "klkk",
      "kkkk",
    );
  }
  function wheel(x) {
    stamp(
      x,
      21,
      "..kkkkk..",
      ".kwtytwk.",
      "kwmk.kmwk",
      "ktk...ktk",
      "kyk.y.kwk",
      "ktk...ktk",
      "kwmk.kmwk",
      ".kwwwwwk.",
      "..kkkkk..",
    );
    stamp(
      x + 2,
      23,
      ...(phase === 0
        ? ["..t..", "..w..", "twywt", "..w..", "..w.."]
        : phase === 1
          ? [".w..t", ".w.w.", "..y..", ".w.w.", "t..w."]
          : ["t..w.", ".w.w.", "..y..", ".w.w.", ".w..t"]),
    );
  }
  if (mode === "Drive") {
    if (side) {
      stamp(
        1,
        6 + bounce,
        "...kkkkkkk......",
        "..kiiiiiiek.....",
        ".kiifffiiepk....",
        "kiifffiefepk....",
        "kiffffeieppk....",
        "kifffpeppdmk....",
        "kiffepepmddk....",
        "keeepeephddk....",
        "kepeppepdddk....",
        "kpppppppdddk....",
        "kkkkkkkkkkkk....",
      );
      rider(15, 6 + bounce, 13);
      stamp(
        0,
        17,
        ".kkkkkkkkkkkkkkkkk.............",
        ".kytttyttyttttttwk.............",
        ".kwnnnwnnwnnnnnnwkkkkkkkkkkk...",
        ".ktyyytyytyyyyttwwwwwwwwwwnk...",
        ".kwbbbwbbwwbbbbbnkkkkkkkkkkk...",
        ".kwwnnwnnwnnnnnnnk.............",
        "..kkkkkkkkkkkkkkk..............",
      );
      wheel(1);
      wheel(10);
      for (const [x, p] of [
        [20, phase],
        [25, -phase],
      ])
        stamp(x + p, 23, "kdk", "kdk", "kbk", "kek", "kkk", "kkk");
      stamp(
        17,
        12 + bounce,
        "........k.k....",
        ".......kmkk....",
        "......kdbcbk...",
        ".....kdbchkck..",
        ".....kdbcbybbk.",
        "....kdbccbykdk.",
        ".kkkkbbycbkkk..",
        "kbcccybcybk....",
        "kcbccyccbbk....",
        "kbbmbymmbbk....",
        ".kmmmmmmdk.....",
        "..kkk.kkk......",
      );
      stamp(17, 22, ".kkb......kk..", ".kbk.....kbk..");
    } else {
      stamp(
        11,
        back ? 1 : 15,
        ".k..kk..k.",
        ".kkkddkkk.",
        ".kbchccbk.",
        "kbbdydbbbk",
        "kkkbybkkdk",
        ".kbyyyybk.",
        ".kddbbddk.",
        "..kkddkk..",
        "....kk....",
      );
      if (back) {
        rider(16, 3 + bounce, 12);
        leg(11, 23, phase);
        leg(17, 23, -phase);
      }
      stamp(
        4,
        back ? 9 : 3,
        ".....kkkkkkkkkkkkkk.....",
        "...kkiiiiifffiiieepkk...",
        "..kiifffffffffffieepk...",
        ".kiifffiiiiiiiiiiieepk..",
        ".kifiiieeeeeeeeeeeiepk..",
        "kifieeppppppppppppeiepk.",
        "kifiipkkkkkkkkkkkkpiepk.",
        "kifiipkmdddmmdmmmkpiepk.",
        "keiiipkmdmmmmmmdmkpeepk.",
        "keeiepkmddmdddmddkpeepk.",
        "kpeeepkddddddddddkppppk.",
        "kpppppkkkkkkkkkkkkppppk.",
        "kkkkkkkkkkkkkkkkkkkkkkk.",
      );
      stamp(
        4,
        back ? 20 : 15,
        "kkkkkkkkkkkkkkkkkkkkkkk",
        "ktyttytttttyttttyytttwk",
        "kwnnnwnnnnnwnnnnnwnnnwk",
        "kttwwtwwwwwtwwwwwtwwwwk",
        "kwnnnwnnnnnwnnnnnwnnnnk",
        "kkkkkkkkkkkkkkkkkkkkkkk",
      );
      for (const x of [4, 24])
        stamp(
          x,
          20 + bounce,
          "kkk",
          "kwk",
          "ktk",
          "kwk",
          "kwk",
          "knk",
          "knk",
          "knk",
          "kkk",
        );
      if (front) {
        rider(16, 5 + bounce, 13);
        leg(11, 23, phase);
        leg(17, 23, -phase);
        horseHead(11, 12 + bounce);
      }
    }
    return;
  }
  function horseHead(x, y) {
    stamp(
      x,
      y,
      "k..kkkk..k",
      "kkkdmmdkkk",
      "kbbdmmdcbk",
      ".kchyyhck.",
      "kbbcyyccbk",
      "kkkcyyckkk",
      "kikcyyckik",
      ".kbyyyyck.",
      ".kbceecbk.",
      ".kdppppdk.",
      "..kdbbdk..",
      "..kddddk..",
      "...kkkk...",
    );
  }
  if (side) {
    leg(8, 23, -phase * 2, true);
    leg(18, 22, phase * 2, true);
    stamp(
      0,
      16 + bounce,
      "...kkk.",
      "..kdddk",
      ".kdbmdk",
      "kdbmdk.",
      "kdmddk.",
      "kddkk..",
      "kdk....",
      "kk.....",
    );
    stamp(
      4,
      11 + bounce,
      "................k..k.......",
      "...............kdkkbk......",
      "..............kdmbbcbk.....",
      ".............kdmchhhbbk....",
      "............kdmbccckebbk...",
      "...........kdmbycbbkbbcbk..",
      "...kkkkkkkkdmbcbybcbbybmdk.",
      ".kkhhccbbbbbbcbbbybbbydddk.",
      "kchcccccyrrrrryccbykkkkkk..",
      "kbccccccyrrurryccbbk.......",
      "kbccbcbbbyrrrybbcbmk.......",
      "kbbbbmbbbyvuvybbmmk........",
      ".kmbmmmmmmyyymbmdk.........",
      "..kkkddddddddddkk..........",
      ".....kkkkkkkkkk............",
    );
    leg(5, 22, phase * 2);
    leg(20, 23, -phase * 2);
    rider(14, -1 + bounce, 20);
    stamp(
      11,
      17 + bounce,
      ".kkkkk..",
      "kggsskk.",
      "kssgdk..",
      ".kdddk..",
      ".kmddkk.",
      ".kdddmbk",
      "..kkkkk.",
    );
    stamp(17, 16 + bounce, "..y.....y", "...y...y.", "....yyy..");
  } else {
    leg(9, 23, phase);
    leg(18, 23, -phase);
    stamp(
      7,
      15 + bounce,
      "...kkkkkkkkkkkk...",
      "..krvyhhchhcyuvk..",
      ".krrycccccccyrrrk.",
      "kvrbycccccccbyrrvk",
      "kbbycccbbbcccbbybk",
      "kbbbcbbmbbmbbccbbk",
      "kmbbbbmmmmmmbbbbmk",
      ".kmbbmmmddmmmbbmk.",
      "..kmbmmddddmmbmk..",
      "...kkkkmmmmkkkk...",
      ".......kkkk.......",
    );
    rider(16, -1 + bounce, 20);
    if (front) horseHead(11, 12 + bounce);
    else
      stamp(
        13,
        18 + bounce,
        ".kkkk.",
        "kdmmdk",
        "kddmdk",
        "kdmmdk",
        "kdmmdk",
        "kddmdk",
        ".kddk.",
        ".kddk.",
        "..kk..",
      );
  }
}
for (const [name, directions] of [
  [
    "travel",
    ["idle", "idle", "right", "right", "right", "left", "left", "left"],
  ],
  ["travel-vertical", ["south", "south", "south", "north", "north", "north"]],
]) {
  const width = directions.length * 32,
    height = 15 * 32,
    buf = Buffer.alloc(width * height * 4);
  directions.forEach((dir, i) => {
    const step =
      dir === "idle" ? i : (i - (directions.length === 8 ? 2 : 0)) % 3;
    for (let r = 0; r < 15; r++)
      draw(
        buf,
        width,
        i * 32,
        r * 32,
        r === 14 ? "Sail" : r < 7 ? "Ride" : "Drive",
        r % 7,
        dir,
        step,
      );
  });
  await sharp(buf, { raw: { width, height, channels: 4 } })
    .png({ palette: true, colours: 256, dither: 0 })
    .toFile(asset(name));
}
