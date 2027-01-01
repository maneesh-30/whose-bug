import { MongoClient } from 'mongodb';

// MongoDB Atlas cluster in Mumbai (AWS ap-south-1)
const client = new MongoClient(process.env.MONGODB_URI);

export async function stockOf(sku) {
  await client.connect();
  const item = await client.db('shop').collection('stock').findOne({ sku });
  return item?.count ?? 0;
}
