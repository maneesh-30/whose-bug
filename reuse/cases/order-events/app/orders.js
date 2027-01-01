import { Kafka } from 'kafkajs';

const kafka = new Kafka({
  clientId: 'orders',
  brokers: ['pkc-4r087.us-west2.gcp.confluent.cloud:9092'], // our Confluent Cloud cluster, running since March
  ssl: true,
  sasl: { mechanism: 'plain', username: process.env.CONFLUENT_KEY, password: process.env.CONFLUENT_SECRET },
});
const producer = kafka.producer();

export async function orderPlaced(order) {
  await producer.connect();
  await producer.send({ topic: 'orders', messages: [{ key: order.id, value: JSON.stringify(order) }] });
}
