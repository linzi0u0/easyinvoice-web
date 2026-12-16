import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { Agent, request } from "node:https";

export const hash = (value) => createHash("sha256").update(value).digest("hex");
const mac = (key, value) => createHmac("sha256", key).update(value).digest();
export function sign(parts, secret) {
  return createHash("md5")
    .update(parts.join("") + secret)
    .digest("hex");
}

export function validNotification(p, secret) {
  if (
    !secret ||
    !p.aoid ||
    !p.pay_time ||
    !p.order_id ||
    !/^1(?:\.0{1,2})?$/.test(p.pay_price) ||
    !/^[a-f0-9]{32}$/i.test(p.sign)
  )
    return false;
  return timingSafeEqual(
    Buffer.from(p.sign, "hex"),
    Buffer.from(
      sign([p.aoid, p.order_id, p.pay_price, p.pay_time], secret),
      "hex",
    ),
  );
}

export async function order(id, env) {
  const name = "EasyInvoice 发票查验 10 次",
    price = "1.00",
    pay_type = "native";
  const notify_url = env.SITE_URL + "/api/xorpay/notify";
  const body = new URLSearchParams({
    name,
    price,
    pay_type,
    order_id: id,
    notify_url,
    expire: "600",
    sign: sign([name, pay_type, price, id, notify_url], env.XORPAY_APP_SECRET),
  });
  const res = await fetch(
    "https://xorpay.com/api/pay/" + encodeURIComponent(env.XORPAY_AID),
    {
      method: "POST",
      body,
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    },
  );
  const data = await res.json();
  if (!res.ok || data.status !== "ok" || !data.aoid || !data.info?.qr)
    throw Error("order");
  return { aoid: String(data.aoid), qr: data.info.qr };
}

export function interpret(data, f) {
  const r = data?.Response;
  if (!r?.RequestId) throw Error("missing provider response");
  const ref = r.RequestId;
  if (r.Error?.Code === "FailedOperation.InvoiceMismatch")
    return { status: "信息不一致", ref };
  if (r.Error) throw Error("provider unavailable");
  const inv = r.Invoice;
  if (!inv?.Number || !["Y", "N"].includes(inv.IsAbandoned))
    throw Error("incomplete response");
  if (
    inv.Number !== f.number ||
    (f.number.length === 8 && inv.Code !== f.code) ||
    (inv.Date && inv.Date.replaceAll("-", "") !== f.date)
  )
    return { status: "信息不一致", ref };
  if (inv.IsAbandoned === "Y") return { status: "发票作废", ref };
  if (inv.RedLetterInvoiceMark) return { status: "红字发票", ref };
  const amount =
    f.number.length === 20 ? inv.AmountWithTax : inv.AmountWithoutTax;
  if (!f.check && (amount == null || amount === ""))
    throw Error("missing amount");
  if (!f.check && Number(amount) !== Number(f.amount))
    return { status: "信息不一致", ref };
  return { status: "核验通过", ref };
}

export async function verify(f, env, viaProxy) {
  const host = "ocr.tencentcloudapi.com",
    action = "VatInvoiceVerifyNew",
    type = "application/json; charset=utf-8";
  const body = JSON.stringify({
    InvoiceNo: f.number,
    InvoiceDate:
      f.date.slice(0, 4) + "-" + f.date.slice(4, 6) + "-" + f.date.slice(6),
    ...(f.number.length === 8 ? { InvoiceCode: f.code } : {}),
    ...(f.check
      ? { CheckCode: f.check }
      : { Amount: Number(f.amount).toFixed(2) }),
  });
  const timestamp = Math.floor(Date.now() / 1000);
  const day = new Date(timestamp * 1000).toISOString().slice(0, 10);
  const scope = day + "/ocr/tc3_request",
    method = "TC3-HMAC-SHA256";
  const signed = "content-type;host;x-tc-action";
  const canonical = [
    "POST",
    "/",
    "",
    "content-type:" +
      type +
      "\nhost:" +
      host +
      "\nx-tc-action:" +
      action.toLowerCase() +
      "\n",
    signed,
    hash(body),
  ].join("\n");
  const key = mac(
    mac(mac("TC3" + env.TENCENT_SECRET_KEY, day), "ocr"),
    "tc3_request",
  );
  const signature = mac(
    key,
    [method, timestamp, scope, hash(canonical)].join("\n"),
  ).toString("hex");
  const headers = {
    "Content-Type": type,
    "X-TC-Action": action,
    "X-TC-Timestamp": String(timestamp),
    "X-TC-Version": "2018-11-19",
    Authorization:
      method +
      " Credential=" +
      env.TENCENT_SECRET_ID +
      "/" +
      scope +
      ", SignedHeaders=" +
      signed +
      ", Signature=" +
      signature,
  };
  // Only an operator-provisioned gateway can be used, and only for this HTTPS origin.
  const agent = viaProxy
    ? new Agent({ proxyEnv: { HTTPS_PROXY: env.VERIFY_PROXY_URL } })
    : undefined;
  const data = await new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: host,
        path: "/",
        method: "POST",
        headers,
        agent,
        signal: AbortSignal.timeout(18000),
      },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          body += chunk;
          if (body.length > 2000000) res.destroy(Error("large response"));
        });
        res.on("error", reject);
        res.on("end", () => {
          try {
            if (res.statusCode !== 200) throw Error("upstream");
            resolve(JSON.parse(body));
          } catch (e) {
            reject(e);
          }
        });
      },
    );
    req.on("error", reject);
    req.end(body);
  }).finally(() => agent?.destroy());
  return interpret(data, f);
}
