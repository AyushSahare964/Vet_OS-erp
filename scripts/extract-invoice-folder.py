"""Parse every invoice PDF under a folder (recursively) into JSON. Read-only on the PDFs.

    python scripts/extract-invoice-folder.py "<folder>" "<out.json>"

Output holds one entry per distinct bill; byte-identical and same-content copies are dropped.
"""
import collections, datetime, hashlib, json, os, re, sys
import pymupdf


def rs(s):
    return float(re.sub(r"[^0-9.\-]", "", s.replace("Rs.", "").replace("Rs", "")) or 0)


def parse(text):
    L = [x.strip() for x in text.split("\n") if x.strip()]
    i = L.index("Invoice No:")
    labels, j = [], i
    while L[j].endswith(":"):
        labels.append(L[j]); j += 1
    m = dict(zip(labels, L[j:j + len(labels)]))
    b = {"printedNo": m["Invoice No:"], "owner": m["Issued to:"],
         "date": datetime.datetime.strptime(m["Date Issued:"], "%d %b %Y").date().isoformat(),
         "gstin": m.get("GSTIN:", "")}
    if not re.fullmatch(r"INV/\d{4}-\d\d/\d+", b["printedNo"]):
        raise ValueError("unexpected invoice number " + b["printedNo"])
    pet = [x.strip() for x in L[L.index("Pet Information:") + 1].split("|")] if "Pet Information:" in L else []
    pet += [""] * (4 - len(pet))
    b["pet"] = {"name": pet[0], "species": pet[1], "breed": pet[2].replace("Breed:", "").strip()}
    start = L.index("PARTICULARS")
    hdr_end = L.index("TOTAL", start)
    has_gst = "GST %" in L[start:hdr_end]
    end = L.index("SUBTOTAL")
    k, cat, items = hdr_end + 1, "", []
    while k < end:
        if k + 2 < end and re.fullmatch(r"\d+(\.\d+)?", L[k + 1]) and L[k + 2].startswith("Rs."):
            it = {"category": cat, "name": L[k], "qty": float(L[k + 1]), "price": rs(L[k + 2])}
            k += 3
            if has_gst:
                it["gst"] = float(L[k].replace("%", "")); k += 1
            it["total"] = rs(L[k]); k += 1
            items.append(it)
        else:
            cat = L[k]; k += 1
    b["items"] = items
    tail = L[end:]
    t = {key: rs(tail[tail.index(key) + 1]) for key in
         ["SUBTOTAL", "DISCOUNT", "GST AMOUNT", "ROUND-OFF", "TOTAL AMOUNT", "AMOUNT PAID", "BALANCE DUE"] if key in tail}
    for key in ["TOTAL AMOUNT", "AMOUNT PAID"]:
        if key not in t:
            raise ValueError("missing " + key)
    b["totals"] = t
    ci = L.index("Client Info:") if "Client Info:" in L else None
    phone = re.sub(r"\D", "", L[ci + 2]) if ci is not None and len(L) > ci + 2 else ""
    b["phone"] = phone[-10:]
    # printed subtotal (+ GST) - discount + round-off must equal the printed total. Line totals can exceed the
    # subtotal: per-line discounts are not printed as their own row.
    sub = t.get("SUBTOTAL", sum(i["total"] for i in items))
    calc = sub - abs(t.get("DISCOUNT", 0)) + t.get("ROUND-OFF", 0)
    b["reconciles"] = bool(items) and min(abs(calc - t["TOTAL AMOUNT"]), abs(calc + t.get("GST AMOUNT", 0) - t["TOTAL AMOUNT"])) <= 1.0
    return b


def main(root, out):
    seen_bytes, seen_content, bills, failed, other = set(), set(), [], [], []
    copies = 0
    for d, _, files in os.walk(root):
        for name in sorted(files):
            if not name.lower().endswith(".pdf"):
                continue
            path = os.path.join(d, name)
            raw = open(path, "rb").read()
            digest = hashlib.sha256(raw).hexdigest()
            if digest in seen_bytes:
                copies += 1
                continue
            seen_bytes.add(digest)
            try:
                with pymupdf.open(stream=raw, filetype="pdf") as doc:
                    text, pages = "\n".join(p.get_text() for p in doc), doc.page_count
            except Exception as e:
                failed.append((path, str(e))); continue
            if "Invoice No:" not in text:
                other.append(path); continue
            try:
                b = parse(text)
            except Exception as e:
                failed.append((path, repr(e))); continue
            key = (b["printedNo"], b["date"], b["owner"].lower(), b["totals"]["TOTAL AMOUNT"], b["totals"]["AMOUNT PAID"],
                   tuple((i["name"], i["qty"], i["total"]) for i in b["items"]))
            if key in seen_content:
                copies += 1
                continue
            seen_content.add(key)
            b.update(file=os.path.abspath(path), sha256=digest, pages=pages)
            bills.append(b)
    bills.sort(key=lambda b: (b["date"], b["printedNo"]))
    with open(out, "w", encoding="utf-8") as f:
        json.dump(bills, f, indent=1)

    print(f"bills: {len(bills)}  duplicate copies dropped: {copies}  non-invoice PDFs: {len(other)}  unreadable: {len(failed)}")
    print("by month:", dict(sorted(collections.Counter(b["date"][:7] for b in bills).items())))
    by_no = collections.defaultdict(list)
    for b in bills:
        by_no[b["printedNo"]].append(b)
    for no, group in by_no.items():
        if len(group) > 1:
            print("SAME NUMBER, DIFFERENT BILL:", no, [(b["date"], b["owner"], b["totals"]["TOTAL AMOUNT"]) for b in group])
    for b in bills:
        if not b["reconciles"]:
            print("TOTALS DO NOT ADD UP:", b["printedNo"], b["file"])
    for p, e in failed:
        print("UNREADABLE:", p, e)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
