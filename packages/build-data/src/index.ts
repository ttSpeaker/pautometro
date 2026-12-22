import { buildData } from './json-builder.js';
import { buildOgImages } from './og-builder.js';

async function main() {
  try {
    console.log('Starting data generation...');
    await buildData();
    console.log('Starting OG images generation...');
    await buildOgImages();
    console.log('Data generation completed successfully.');
    process.exit(0);
  } catch (err) {
    console.error('Error during data generation:', err);
    process.exit(1);
  }
}

main();
