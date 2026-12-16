export type Fields = {
  number: string;
  code: string;
  date: string;
  amount: string;
};
export const blank: Fields = { number: "", code: "", date: "", amount: "" };

export function validDate(s: string) {
  if (!/^20\d{6}$/.test(s)) return false;
  const d = new Date(Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6)));
  return d.toISOString().slice(0, 10).replaceAll("-", "") === s;
}

export function complete(f: Fields) {
  return (
    (/^\d{20}$/.test(f.number) ||
      (/^\d{8}$/.test(f.number) && /^\d{10}(\d{2})?$/.test(f.code))) &&
    validDate(f.date) &&
    /^-?\d{1,12}(\.\d{1,2})?$/.test(f.amount)
  );
}

export function fromText(source: string): Fields {
  const text = source
    .normalize("NFKC")
    .replace(/[ \t\u3000]/g, "")
    .replace(/,(\d{3})/g, "$1");
  const parts = text.match(/(20\d{2})[年./-](\d{1,2})[月./-](\d{1,2})/);
  const date = parts
    ? parts[1] + parts[2].padStart(2, "0") + parts[3].padStart(2, "0")
    : (text.match(/(?<!\d)20\d{6}(?!\d)/g)?.find(validDate) ?? "");
  const number =
    text.match(/(?:发票号码|票号|号码):?\s*(\d{20}|\d{8})(?!\d)/)?.[1] ??
    text.match(/(?<!\d)\d{20}(?!\d)/)?.[0] ??
    text.match(/(?<!\d)\d{8}(?!\d)/g)?.find((n) => n !== date) ??
    "";
  const code =
    text.match(/(?:发票代码|代码):?\s*(\d{12}|\d{10})(?!\d)/)?.[1] ??
    (number.length === 8
      ? text.match(/(?<!\d)\d{10}(?:\d{2})?(?!\d)/)?.[0]
      : "");
  const amount =
    text.match(
      /(?:小写\)?|价税合计|总金额|开票金额)[:¥￥\s]*(-?\d+\.\d{2})(?!\d)/,
    )?.[1] ??
    text.match(/金额[:¥￥\s]*(-?\d+\.\d{2})(?!\d)/)?.[1] ??
    text
      .match(/[¥￥](-?\d+\.\d{2})(?!\d)/g)
      ?.at(-1)
      ?.slice(1) ??
    text.match(/-?\d+\.\d{2}(?!\d)/g)?.at(-1) ??
    "";
  return {
    number,
    code: code ?? "",
    date: validDate(date) ? date : "",
    amount: amount.length <= 16 ? amount : "",
  };
}

export function fromQR(value: string) {
  const [, , code, number, amount, date] = value.trim().split(",");
  if (!number || !/^(?:\d{8}|\d{20})$/.test(number) || !validDate(date)) return;
  return {
    number,
    code: /^\d{10}(\d{2})?$/.test(code) ? code : "",
    date,
    amount: /^-?\d{1,12}(\.\d{1,2})?$/.test(amount) ? amount : "",
  };
}
