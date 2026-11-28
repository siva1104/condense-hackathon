require("dotenv").config();
const { Kafka, Partitioners } = require("kafkajs");

async function run() {
  const brokers = (process.env.KAFKA_BROKERS || "")
    .split(",")
    .map((b) => b.trim())
    .filter(Boolean);
  const topic = process.env.KAFKA_TOPIC;
  const groupId = `${process.env.KAFKA_GROUP_PREFIX || "the-outlier_"}smoke-test-group`;

  if (!brokers.length || !topic || !process.env.KAFKA_USERNAME || !process.env.KAFKA_PASSWORD) {
    throw new Error("Missing Kafka config in simulator/.env");
  }

  const kafka = new Kafka({
    clientId: "condense-hackathon-smoketest",
    brokers,
    ssl: process.env.KAFKA_SSL === "true", // false for SASL_PLAINTEXT
    sasl: {
      mechanism: (process.env.KAFKA_SASL_MECHANISM || "scram-sha-512").toLowerCase(),
      username: process.env.KAFKA_USERNAME,
      password: process.env.KAFKA_PASSWORD,
    },
  });

  const producer = kafka.producer({ createPartitioner: Partitioners.DefaultPartitioner });
  const consumer = kafka.consumer({ groupId });

  await producer.connect();
  await consumer.connect();
  await consumer.subscribe({ topic, fromBeginning: false });

  await consumer.run({
    eachMessage: async ({ topic: t, partition, message }) => {
      console.log(`[RECEIVED] ${t}[${partition}]:`, message.value.toString());
      await consumer.disconnect();
      await producer.disconnect();
      process.exit(0);
    },
  });

  setTimeout(async () => {
    const payload = {
      vehicle_id: "BLR-EV-TEST",
      status: "PING",
      timestamp: new Date().toISOString(),
    };
    await producer.send({
      topic,
      messages: [{ key: "BLR-EV-TEST", value: JSON.stringify(payload) }],
    });
    console.log(`[SENT] Test event to ${topic}`);
  }, 2000);
}

run().catch((err) => {
  console.error("[KAFKA ERROR]", err.message);
  process.exit(1);
});