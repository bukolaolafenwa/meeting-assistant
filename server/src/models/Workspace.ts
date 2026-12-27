import {Schema,model} from "mongoose";

const member = new Schema({
  account:{type:Schema.Types.ObjectId,ref:"User",required:true},
  role:{type:String,enum:["Viewer","Editor"],required:true}
},{_id:false});

const schema=new Schema({
  owner:{type:Schema.Types.ObjectId,ref:"User",required:true},
  name:{type:String,required:true,maxlength:80},
  nameKey:{type:String,required:true},
  members:{type:[member],default:[]},
  meetings:{type:[{type:Schema.Types.ObjectId,ref:"Meeting",required:true}],default:[]},
  version:{type:Number,default:0},
  editLock:{type:Number,default:0}
},{timestamps:true});
schema.index({owner:1,nameKey:1},{unique:true});
schema.index({"members.account":1});
export const Workspace=model("Workspace",schema);
