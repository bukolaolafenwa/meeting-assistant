import {readBudget,saveBudget,validLimits} from "../services/budget";
import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth";
import { summary } from "../services/aiUsage";

export const usageRouter=Router();
usageRouter.get("/",requireAuth,async(req,res)=>{
  res.set("Cache-Control","private, no-store");
  const days=req.query.days ?? "7";
  if(days!=="1" && days!=="7" && days!=="30"){
    res.status(400).json({message:"Choose 1, 7 or 30 days."});
    return;
  }
  try { res.json(await summary(String(res.locals.user.id),Number(days))); }
  catch { res.status(503).json({message:"Usage unavailable. Please refresh."}); }
});


usageRouter.get("/budget",requireAuth,async(_req,res)=>{
  res.set("Cache-Control","private, no-store");
  try {
    const {version,limits,used,day}=await readBudget(String(res.locals.user.id));
    res.json({version,limits,used,day});
  } catch { res.status(503).json({message:"Cannot load limits."}); }
});

usageRouter.put("/budget",requireAuth,async(req,res)=>{
  res.set("Cache-Control","private, no-store");
  const {version,limits}=req.body??{};
  if(!req.is("application/json") || !Number.isSafeInteger(version) || version<0 || !validLimits(limits)){
    res.status(400).json({message:"Enter whole numbers from 0 to 100,000,000 or leave blank."});
    return;
  }
  try {
    const saved=await saveBudget(String(res.locals.user.id),version,limits);
    if(!saved) { res.status(409).json({message:"Limits changed elsewhere. Reload limits first."}); return; }
    res.json({version:version+1});
  } catch { res.status(503).json({message:"Could not confirm the save. Reload limits."}); }
});
