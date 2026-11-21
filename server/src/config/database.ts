import mongoose from "mongoose";

export async function connectDatabase(): Promise<void> {
  const uri = process.env.MONGODB_URI;

  if (!uri) {
    throw new Error("MONGODB_URI is missing from server/.env.");
  }

  await mongoose.connect(uri, {
    dbName: "meeting_assistant",
    serverSelectionTimeoutMS: 10000,
  });

  console.log("MongoDB connected.");
}