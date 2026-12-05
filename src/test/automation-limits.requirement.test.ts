// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { testDb } from './db';

let db: PGlite;
beforeAll(async () => { db = await testDb(); });
afterAll(async () => { await db?.close(); });

describe('Automation fields reject values outside their specified length and channel limits', () => {
  it.each([
    ['a lead email over 120 characters', "insert into public.enquiry_leads(name,phone,project_type,email) values ('Alex','919333333333','Residential',repeat('x',121))"],
    ['a Google review URL over 300 characters', "update public.site_settings set google_review_url=repeat('x',301)"],
    ['an owner phone under 7 characters', "update public.automation_settings set owner_phone='123456'"],
    ['an owner phone over 25 characters', "update public.automation_settings set owner_phone=repeat('1',26)"],
    ['an unsupported conversation channel', "insert into public.conversations(channel,contact) values ('email','Alex')"],
    ['a conversation contact over 120 characters', "insert into public.conversations(contact) values (repeat('x',121))"],
    ['an unsupported outbound channel', "insert into public.outbound_messages(channel,automation) values ('instagram','lead_welcome')"],
    ['an empty automation name', "insert into public.outbound_messages(automation) values ('')"],
    ['an automation name over 60 characters', "insert into public.outbound_messages(automation) values (repeat('x',61))"],
    ['a dedupe key over 200 characters', "insert into public.outbound_messages(automation,dedupe_key) values ('lead_welcome',repeat('x',201))"],
    ['a media URL over 1000 characters', "insert into public.outbound_messages(automation,media_url) values ('lead_welcome',repeat('x',1001))"],
    ['an outbound error over 1000 characters', "insert into public.outbound_messages(automation,error) values ('lead_welcome',repeat('x',1001))"],
  ])('The server cannot store %s', async (_case, query) => {
    await expect(db.query(query)).rejects.toThrow(/check constraint/);
  });
  it('The server cannot store an inbound body over 4000 characters', async () => {
    const c = (await db.query<{id:string}>("insert into public.conversations(contact) values ('inbound-body') returning id")).rows[0];
    if (!c) throw new Error('Conversation missing');
    await expect(db.query('insert into public.inbound_messages(conversation_id,body) values ($1,$2)',[c.id,'x'.repeat(4001)])).rejects.toThrow(/check constraint/);
  });
  it('The server cannot store an inbound transcript over 8000 characters', async () => {
    const c = (await db.query<{id:string}>("insert into public.conversations(contact) values ('inbound-transcript') returning id")).rows[0];
    if (!c) throw new Error('Conversation missing');
    await expect(db.query('insert into public.inbound_messages(conversation_id,transcript) values ($1,$2)',[c.id,'x'.repeat(8001)])).rejects.toThrow(/check constraint/);
  });
  it('The server cannot store an unsupported inbound kind', async () => {
    const c = (await db.query<{id:string}>("insert into public.conversations(contact) values ('inbound-kind') returning id")).rows[0];
    if (!c) throw new Error('Conversation missing');
    await expect(db.query("insert into public.inbound_messages(conversation_id,kind) values ($1,'video')",[c.id])).rejects.toThrow(/check constraint/);
  });
  it('The server cannot store a quote token over 100 characters', async () => {
    const q = (await db.query<{id:string}>("insert into public.quotes(client_name,client_phone,project_type) values ('Alex','919888888888','Residential') returning id")).rows[0];
    if (!q) throw new Error('Quote missing');
    await expect(db.query('insert into public.quote_links(quote_id,token) values ($1,$2)',[q.id,'x'.repeat(101)])).rejects.toThrow(/check constraint/);
  });
});

describe('Leads default to form without opting out and accept scores at both boundaries', () => {
  it('A new lead defaults to form and has not opted out', async () => {
    expect((await db.query("insert into public.enquiry_leads(name,phone,project_type) values ('Alex','919444444444','Residential') returning source,opted_out")).rows).toEqual([{source:'form',opted_out:false}]);
  });
  it.each([0,100])('The server can store a lead score of %s', async score => {
    expect((await db.query("insert into public.enquiry_leads(name,phone,project_type,score) values ('Alex',$1,'Residential',$2) returning score", [`91955555555${score}`, score])).rows).toEqual([{score}]);
  });
});

describe('Inbound provider IDs and quote link tokens cannot be duplicated', () => {
  it('The server cannot store the same inbound provider ID twice', async () => {
    const c = (await db.query<{id:string}>("insert into public.conversations(contact) values ('inbound-dedupe') returning id")).rows[0];
    if (!c) throw new Error('Conversation missing');
    await db.query("insert into public.inbound_messages(conversation_id,provider_id) values ($1,'provider-test')",[c.id]);
    await expect(db.query("insert into public.inbound_messages(conversation_id,provider_id) values ($1,'provider-test')",[c.id])).rejects.toThrow(/unique constraint/);
  });
  it('The server cannot store the same quote link token twice', async () => {
    const q = (await db.query<{id:string}>("insert into public.quotes(client_name,client_phone,project_type) values ('Alex','919777777777','Residential') returning id")).rows[0];
    if (!q) throw new Error('Quote missing');
    await db.query('insert into public.quote_links(quote_id,token) values ($1,$2)',[q.id,'b'.repeat(32)]);
    await expect(db.query('insert into public.quote_links(quote_id,token) values ($1,$2)',[q.id,'b'.repeat(32)])).rejects.toThrow(/unique constraint/);
  });
});