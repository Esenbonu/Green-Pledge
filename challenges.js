// Challenge list and the "fact" that explains why each one matters.
export const challenges = [
  { challenge: "Avoid using plastic bottles for a day.", fact: "It takes 450 years for a plastic bottle to decompose." },
  { challenge: "Use a reusable water bottle today.", fact: "One million plastic bottles are bought every minute." },
  { challenge: "Separate and recycle all your waste today.", fact: "Only 9% of plastic ever produced has been recycled." },
  { challenge: "Refuse all plastic bags for 24 hours.", fact: "Plastic bags are used for an average of 12 minutes." },
  { challenge: "Pick up 5 pieces of plastic litter.", fact: "Every year, 8 million tons of plastic enter the oceans." },
  { challenge: "Avoid products containing microplastics.", fact: "Microplastics have been found in human blood." },
  { challenge: "Say no to plastic straws today.", fact: "A single plastic straw takes 200 years to decompose." },
  { challenge: "Educate a friend about ocean pollution.", fact: "The Great Pacific Garbage Patch is twice the size of Texas." },
  { challenge: "Plant a flower or herb to support pollinators.", fact: "Bees pollinate 70% of the crops we eat." },
  { challenge: "Plant or care for a tree today.", fact: "One tree absorbs 22 kg of CO2 per year." },
  { challenge: "Eat all your meals today without any food waste.", fact: "Food waste contributes to 10% of global emissions." },
  { challenge: "Wear something second-hand today.", fact: "Globally, it takes 2,700 liters of water to make one cotton T-shirt." },
  { challenge: "Watch a climate documentary and share a fact.", fact: "Climate change causes more extreme weather events." },
  { challenge: "Turn off all lights not in use today.", fact: "Turning off lights can reduce CO2 emissions by 10%." },
  { challenge: "Walk, cycle, or use public transport today.", fact: "Airplanes emit 900 million tons of CO2 each year." },
  { challenge: "Try a fully plant-based meal today.", fact: "Meat production contributes 14.5% of global emissions." },
  { challenge: "Share 3 ways to reduce paper use.", fact: "Deforestation is responsible for 14% of global emissions." },
  { challenge: "Fix a leak or turn off the tap when brushing.", fact: "A leaking faucet can waste 11,000 liters per year." },
  { challenge: "Bring used paper to a GreenPledge collection box.", fact: "Recycling one ton of paper saves about 17 trees." },
  { challenge: "Compost your food scraps today.", fact: "Composting food can reduce landfill waste by 30%." }
];

// Same challenge for everyone on the same day (changes at midnight, local time).
export function getTodaysChallenge(date = new Date()) {
  const dayNumber = Math.floor(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000
  );
  const index = dayNumber % challenges.length;
  return { index, ...challenges[index] };
}

export function getRandomChallenge(excludeIndex = -1) {
  let index;
  do {
    index = Math.floor(Math.random() * challenges.length);
  } while (challenges.length > 1 && index === excludeIndex);
  return { index, ...challenges[index] };
}

export function getFactFor(challengeText) {
  const found = challenges.find(c => c.challenge === challengeText);
  return found ? found.fact : '';
}
