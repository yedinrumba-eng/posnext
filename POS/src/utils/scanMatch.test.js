import { describe, expect, it } from "vitest"
import { scanMatchesItem } from "./scanMatch"
describe("scanMatchesItem", () => {
	it("digits: exact code or barcode, leading zeros ignored", () => {
		for (const item of [{item_code:"0073390055493"},{item_code:"X",barcode:"0073390055493"},{item_code:"X",barcodes:["1","073390055493"]}]) expect(scanMatchesItem("73390055493", item)).toBe(true)
	})
	it("digits: contained or missing code", () => { for (const item of [{item_code:"90073390055493"},{item_code:"X",item_name:"73390055493 mints"},{},null]) expect(scanMatchesItem("73390055493", item)).toBe(false) })
	it("text", () => { expect(scanMatchesItem("coke", {item_code:"1",item_name:"Coke 20oz"})).toBe(true); expect(scanMatchesItem("7up", {item_code:"1"})).toBe(true); expect(scanMatchesItem("coke", null)).toBe(false) })
})
