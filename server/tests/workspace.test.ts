import {it,expect,afterAll,afterEach,vi} from "vitest"
import {readFileSync} from "node:fs"
import request from "supertest"
import {randomUUID} from "node:crypto"
import {app,db} from "../src/app"
import {sendMail} from "../src/mail"
const emails:string[]=[]
async function create(){
 const agent=request.agent(app),email=randomUUID()+"@example.com"
 emails.push(email)
 const {challenge}=(await agent.post("/api/auth/register").send({name:"Test",email,password:randomUUID()}).expect(202)).body
 const code=readFileSync(".mailbox/"+challenge+".txt","utf8")
 const verified=await agent.post("/api/auth/verify").send({challenge,code}).expect(200)
 const session=verified.headers["set-cookie"].find((s:string)=>s.startsWith("ff=")).split(";")[0]
 return {agent,email,session}
}
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs()})
afterAll(async()=>{await db.user.deleteMany({where:{email:{in:emails}}});await db.$disconnect()})
it("requires verified accounts, restricts invitations, prevents stale edits and revokes access",async()=>{
 await request(app).post("/api/auth/register").send({name:"a",email:"invalid@",password:"password"}).expect(400)
 await request(app).post("/api/auth/login").send({email:"invalid@",password:"password"}).expect(400)
 await request(app).post("/api/auth/login").send({email:"nobody@example.com",password:"password"}).expect(401)
 const a=await create(),b=await create()
 const tables=[{id:"t",name:"things",x:5,y:1,count:5,columns:[{name:"id",id:"pk",kind:"Sequence"}]}]
 const p=(await a.agent.post("/api/projects").send({name:"Team",tables}).expect(200)).body
 const path="/api/projects/"+p.id
 const invite=await a.agent.post(path+"/members").send({email:b.email,role:"viewer"}).expect(200)
 await b.agent.get(path).expect(404)
 const endpoint="/api/invitations/"+invite.body.id
 await a.agent.post(endpoint).send({accept:true}).expect(404)
 await b.agent.post(endpoint).send({accept:true}).expect(200)
 expect((await b.agent.get(path)).body.role).toBe("viewer")
 await b.agent.put(path+"/schema").send({tables,revision:1}).expect(404)
 await b.agent.post("/api/generate").send({seed:42,projectId:p.id,revision:1}).expect(200)
 await a.agent.post(path+"/members").send({email:b.email,role:"editor"}).expect(200)
 await b.agent.put(path+"/schema").send({tables,revision:1}).expect(200,{revision:2,role:"editor"})
 expect((await b.agent.get(path+"/revision")).body).toEqual({revision:2,role:"editor"})
 expect((await b.agent.get(path)).body.role).toBe("editor")
 expect((await b.agent.get("/api/projects")).body.projects).toMatchObject([{id:p.id,role:"editor"}])
 expect((await a.agent.get(path)).body).toMatchObject({revision:2,role:"owner"})
 await a.agent.put(path+"/schema").send({tables,revision:1}).expect(409)
 await b.agent.get(path+"/keys").expect(404)
 await b.agent.delete(path).send({}).expect(404)
 await a.agent.delete(path+"/members/"+invite.body.id).send({}).expect(200)
 await b.agent.get(path).expect(404)
 await a.agent.post("/api/auth/logout").send({}).expect(200)
 await request(app).get("/api/projects").set("Cookie",a.session).expect(401)
},30000)
it("seals Gemini keys to a single session and validates generated SQL",async()=>{
 const user=await create(),other=await create()
 const key="test_"+randomUUID()
 const google=vi.fn().mockResolvedValueOnce(Response.json({name:"model"})).mockResolvedValueOnce(Response.json({candidates:[{content:{parts:[{text:JSON.stringify({tables:[{name:"visitors",rowCount:7,sql:"CREATE TABLE visitors(id SERIAL PRIMARY KEY, email TEXT UNIQUE);"}]})}]}}]})).mockResolvedValueOnce(Response.json({candidates:[{content:{parts:[{text:JSON.stringify({tables:[{name:"visitors",rowCount:7,sql:"DROP TABLE visitors;"}]})}]}}]}))
 vi.stubGlobal("fetch",google)
 const response=await user.agent.post("/api/ai/key").send({key}).expect(200)
 const ai=response.headers["set-cookie"][0]
 expect(ai).toContain("HttpOnly")
 expect(ai).not.toContain(key)
 const body={prompt:"Build a visitor list"}
 await request(app).post("/api/ai/generate").set("Cookie",other.session+"; "+ai.split(";")[0]).send(body).expect(400)
 const result=await user.agent.post("/api/ai/generate").send(body).expect(200)
 expect(result.body.tables[0].name).toBe("visitors")
 expect(result.body.tables[0].count).toBe(7)
 expect(JSON.stringify(result.body)).not.toContain(key)
 await user.agent.post("/api/ai/generate").send(body).expect(422)
 await user.agent.delete("/api/ai/key").send({}).expect(200)
 await user.agent.post("/api/ai/generate").send(body).expect(400)
},30000)
it("uses Mailjet v3.1 and detects per-message errors",async()=>{
 vi.stubEnv("MJ_APIKEY_PUBLIC","public");vi.stubEnv("MJ_APIKEY_PRIVATE","private");vi.stubEnv("MAIL_FROM","sender@example.com")
 const api=vi.fn().mockResolvedValueOnce(Response.json({Messages:[{Status:"success"}]})).mockResolvedValueOnce(Response.json({Messages:[{Status:"error"}]}))
 vi.stubGlobal("fetch",api)
 await sendMail("test@example.com","test","code",true)
 expect(api.mock.calls[0][0]).toBe("https://api.mailjet.com/v3.1/send")
 expect(JSON.parse(api.mock.calls[0][1].body).SandboxMode).toBe(true)
 await expect(sendMail("test@example.com","test","code",true)).rejects.toThrow(/Mailjet/)
})
