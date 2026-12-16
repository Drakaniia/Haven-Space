import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

import {
  addresses,
  amenities,
  landlordProfiles,
  properties,
  rooms,
  schema,
  users,
  type Database,
} from '../src/db';

const DEMO_PASSWORD_HASH = '$2b$10$3IZeQRJpGti/mN963p2Aku3Cllxf7OUDwtvOFfykcpu6E0VcJkugi';

const DEMO_LANDLORDS = [
  {
    first_name: 'Lina',
    last_name: 'Santos',
    email: 'lina.santos@haven.demo',
    profile: {
      boarding_house_name: 'Sunrise Boarding House',
      boarding_house_description:
        'A cozy boarding house near UST with friendly staff and clean rooms.',
      property_type: 'Boarding house',
      total_rooms: 6,
      available_rooms: 4,
      city: 'Sampaloc',
      province: 'Manila',
    },
  },
  {
    first_name: 'Ramon',
    last_name: 'Dela Cruz',
    email: 'ramon.delacruz@haven.demo',
    profile: {
      boarding_house_name: 'Greenfield Dormitory',
      boarding_house_description: 'Modern dormitory along Katipunan with study areas for students.',
      property_type: 'Dormitory',
      total_rooms: 8,
      available_rooms: 6,
      city: 'Quezon City',
      province: 'Metro Manila',
    },
  },
  {
    first_name: 'Maria',
    last_name: 'Reyes',
    email: 'maria.reyes@haven.demo',
    profile: {
      boarding_house_name: 'Taft Tower Residences',
      boarding_house_description: 'Secure apartments along Taft Avenue, minutes away from DLSU.',
      property_type: 'Apartment',
      total_rooms: 5,
      available_rooms: 3,
      city: 'Malate',
      province: 'Manila',
    },
  },
] as const;

const DEMO_PROPERTIES = [
  {
    landlordEmail: 'lina.santos@haven.demo',
    address: {
      address_line_1: '123 España Blvd',
      city: 'Sampaloc',
      province: 'Manila',
      latitude: 14.6096,
      longitude: 120.9895,
    },
    title: 'Sunrise Boarding House',
    description:
      'A cozy boarding house along España Boulevard, a short walk from UST. Clean rooms, strong WiFi, and a shared kitchen for students who like to cook.',
    property_type: 'boarding-house',
    price: 3500,
    deposit: 3500,
    advance: '1 month',
    min_stay: '1 month',
    house_rules: [
      'No smoking indoors',
      'Quiet hours from 10pm to 6am',
      'Visitors allowed until 9pm',
    ],
    gender_preference: 'any',
    property_rules:
      'Common areas are cleaned weekly. Please pay rent on or before the 5th of each month.',
    amenities: ['WiFi', 'Air conditioning', 'Furnished', 'Laundry', 'Kitchen', 'CCTV'],
    rooms: [
      {
        room_number: 'Room 1',
        room_type: 'private',
        title: 'Single Room - Room 1',
        description: 'Private room with a single bed, desk, and cabinet.',
        price: 3500,
        deposit: 3500,
        capacity: 1,
        status: 'available',
      },
      {
        room_number: 'Room 2',
        room_type: 'private',
        title: 'Single Room - Room 2',
        description: 'Private room with a single bed, desk, and cabinet.',
        price: 3500,
        deposit: 3500,
        capacity: 1,
        status: 'available',
      },
      {
        room_number: 'Room 3',
        room_type: 'private',
        title: 'Single Room - Room 3',
        description: 'Private room with a single bed, desk, and cabinet.',
        price: 3500,
        deposit: 3500,
        capacity: 1,
        status: 'available',
      },
      {
        room_number: 'Room 4',
        room_type: 'private',
        title: 'Single Room - Room 4',
        description: 'Private room with a single bed, desk, and cabinet.',
        price: 3500,
        deposit: 3500,
        capacity: 1,
        status: 'occupied',
      },
      {
        room_number: 'Room 5',
        room_type: 'shared',
        title: 'Shared Room (2 persons) - Room 5',
        description: 'Shared room for two with bunk beds.',
        price: 1750,
        deposit: 3500,
        capacity: 2,
        status: 'available',
      },
      {
        room_number: 'Room 6',
        room_type: 'shared',
        title: 'Shared Room (2 persons) - Room 6',
        description: 'Shared room for two with bunk beds.',
        price: 1750,
        deposit: 3500,
        capacity: 2,
        status: 'occupied',
      },
    ],
  },
  {
    landlordEmail: 'ramon.delacruz@haven.demo',
    address: {
      address_line_1: '45 Katipunan Ave',
      city: 'Quezon City',
      province: 'Metro Manila',
      latitude: 14.6351,
      longitude: 121.077,
    },
    title: 'Greenfield Dormitory',
    description:
      'Modern dormitory along Katipunan Avenue with dedicated study areas, fast internet, and 24/7 security. Ideal for Ateneo and UP students.',
    property_type: 'dormitory',
    price: 4200,
    deposit: 4200,
    advance: '1 month',
    min_stay: '3 months',
    house_rules: [
      'No smoking anywhere on the property',
      'Study hours observed 7pm-10pm',
      'No pets',
    ],
    gender_preference: 'any',
    property_rules:
      'Monthly rent includes water. Electricity is billed separately based on the sub-meter.',
    amenities: ['WiFi', 'Study area', 'Laundry', 'Security', 'Generator'],
    rooms: [
      {
        room_number: 'Room 1',
        room_type: 'private',
        title: 'Single Room - Room 1',
        description: 'Private dorm room with study desk and high-speed internet.',
        price: 4200,
        deposit: 4200,
        capacity: 1,
        status: 'available',
      },
      {
        room_number: 'Room 2',
        room_type: 'private',
        title: 'Single Room - Room 2',
        description: 'Private dorm room with study desk and high-speed internet.',
        price: 4200,
        deposit: 4200,
        capacity: 1,
        status: 'available',
      },
      {
        room_number: 'Room 3',
        room_type: 'private',
        title: 'Single Room - Room 3',
        description: 'Private dorm room with study desk and high-speed internet.',
        price: 4200,
        deposit: 4200,
        capacity: 1,
        status: 'available',
      },
      {
        room_number: 'Room 4',
        room_type: 'private',
        title: 'Single Room - Room 4',
        description: 'Private dorm room with study desk and high-speed internet.',
        price: 4200,
        deposit: 4200,
        capacity: 1,
        status: 'available',
      },
      {
        room_number: 'Room 5',
        room_type: 'private',
        title: 'Single Room - Room 5',
        description: 'Private dorm room with study desk and high-speed internet.',
        price: 4200,
        deposit: 4200,
        capacity: 1,
        status: 'available',
      },
      {
        room_number: 'Room 6',
        room_type: 'private',
        title: 'Single Room - Room 6',
        description: 'Private dorm room with study desk and high-speed internet.',
        price: 4200,
        deposit: 4200,
        capacity: 1,
        status: 'available',
      },
      {
        room_number: 'Room 7',
        room_type: 'shared',
        title: 'Shared Room (4 persons) - Room 7',
        description: 'Shared room for four with individual lockers.',
        price: 1050,
        deposit: 4200,
        capacity: 4,
        status: 'occupied',
      },
      {
        room_number: 'Room 8',
        room_type: 'shared',
        title: 'Shared Room (4 persons) - Room 8',
        description: 'Shared room for four with individual lockers.',
        price: 1050,
        deposit: 4200,
        capacity: 4,
        status: 'occupied',
      },
    ],
  },
  {
    landlordEmail: 'maria.reyes@haven.demo',
    address: {
      address_line_1: '78 Taft Ave',
      city: 'Malate',
      province: 'Manila',
      latitude: 14.5598,
      longitude: 120.9936,
    },
    title: 'Taft Tower Residences',
    description:
      'Secure apartment units along Taft Avenue, minutes away from DLSU and St. Scholastica. Fully furnished with air conditioning and parking available.',
    property_type: 'apartment',
    price: 5500,
    deposit: 5500,
    advance: '2 months',
    min_stay: '6 months',
    house_rules: [
      'No smoking inside units',
      'Pets allowed with prior approval',
      'Quiet hours 10pm-7am',
    ],
    gender_preference: 'female',
    property_rules: 'Association dues included in rent. Guests must register at the lobby.',
    amenities: ['WiFi', 'Air conditioning', 'Parking', 'CCTV', 'Security', 'Furnished'],
    rooms: [
      {
        room_number: 'Unit 1',
        room_type: 'studio',
        title: 'Studio Unit - Unit 1',
        description: 'Fully furnished studio with air conditioning and private bathroom.',
        price: 5500,
        deposit: 5500,
        capacity: 1,
        status: 'available',
      },
      {
        room_number: 'Unit 2',
        room_type: 'studio',
        title: 'Studio Unit - Unit 2',
        description: 'Fully furnished studio with air conditioning and private bathroom.',
        price: 5500,
        deposit: 5500,
        capacity: 1,
        status: 'available',
      },
      {
        room_number: 'Unit 3',
        room_type: 'studio',
        title: 'Studio Unit - Unit 3',
        description: 'Fully furnished studio with air conditioning and private bathroom.',
        price: 5500,
        deposit: 5500,
        capacity: 1,
        status: 'available',
      },
      {
        room_number: 'Unit 4',
        room_type: 'studio',
        title: 'Studio Unit - Unit 4',
        description: 'Fully furnished studio with air conditioning and private bathroom.',
        price: 5500,
        deposit: 5500,
        capacity: 1,
        status: 'occupied',
      },
      {
        room_number: 'Unit 5',
        room_type: 'studio',
        title: 'Studio Unit - Unit 5',
        description: 'Fully furnished studio with air conditioning and private bathroom.',
        price: 5500,
        deposit: 5500,
        capacity: 1,
        status: 'occupied',
      },
    ],
  },
  {
    landlordEmail: 'lina.santos@haven.demo',
    address: {
      address_line_1: '12 Aguinaldo Hwy',
      city: 'Dasmariñas',
      province: 'Cavite',
      latitude: 14.3294,
      longitude: 120.9367,
    },
    title: 'Casa Amara Boarding House',
    description:
      'Affordable and homey boarding house along Aguinaldo Highway, walking distance to DCAT and nearby schools in Dasmariñas.',
    property_type: 'boarding-house',
    price: 3000,
    deposit: 3000,
    advance: '1 month',
    min_stay: '1 month',
    house_rules: ['No smoking indoors', 'Curfew at 11pm on weekdays', 'No visitors overnight'],
    gender_preference: 'any',
    property_rules:
      'Rent is due on the 1st of every month. Late payments incur a 100 peso fee per day.',
    amenities: ['WiFi', 'Parking', 'Kitchen', 'Laundry'],
    rooms: [
      {
        room_number: 'Room 1',
        room_type: 'private',
        title: 'Single Room - Room 1',
        description: 'Simple private room with a bed and study table.',
        price: 3000,
        deposit: 3000,
        capacity: 1,
        status: 'available',
      },
      {
        room_number: 'Room 2',
        room_type: 'private',
        title: 'Single Room - Room 2',
        description: 'Simple private room with a bed and study table.',
        price: 3000,
        deposit: 3000,
        capacity: 1,
        status: 'available',
      },
      {
        room_number: 'Room 3',
        room_type: 'private',
        title: 'Single Room - Room 3',
        description: 'Simple private room with a bed and study table.',
        price: 3000,
        deposit: 3000,
        capacity: 1,
        status: 'available',
      },
      {
        room_number: 'Room 4',
        room_type: 'shared',
        title: 'Shared Room (2 persons) - Room 4',
        description: 'Shared room for two with bunk beds.',
        price: 1500,
        deposit: 3000,
        capacity: 2,
        status: 'available',
      },
    ],
  },
  {
    landlordEmail: 'ramon.delacruz@haven.demo',
    address: {
      address_line_1: '56 Mabini St',
      city: 'Baguio City',
      province: 'Benguet',
      latitude: 16.4023,
      longitude: 120.596,
    },
    title: 'Baguio Pine Haven',
    description:
      'Cozy studio units in the heart of Baguio with mountain views, heated showers, and a quiet study lounge. Perfect for SLU and BSU students.',
    property_type: 'studio-unit',
    price: 4800,
    deposit: 4800,
    advance: '1 month',
    min_stay: '3 months',
    house_rules: ['No smoking inside units', 'Keep noise down after 9pm', 'No pets'],
    gender_preference: 'male',
    property_rules: 'Electricity and water billed monthly based on submeter reading.',
    amenities: ['WiFi', 'Furnished', 'Kitchen', 'Security'],
    rooms: [
      {
        room_number: 'Unit A',
        room_type: 'studio',
        title: 'Studio Unit - Unit A',
        description: 'Studio with a queen bed, kitchenette, and mountain view.',
        price: 4800,
        deposit: 4800,
        capacity: 1,
        status: 'available',
      },
      {
        room_number: 'Unit B',
        room_type: 'studio',
        title: 'Studio Unit - Unit B',
        description: 'Studio with a queen bed, kitchenette, and mountain view.',
        price: 4800,
        deposit: 4800,
        capacity: 1,
        status: 'available',
      },
      {
        room_number: 'Unit C',
        room_type: 'studio',
        title: 'Studio Unit - Unit C',
        description: 'Studio with a queen bed, kitchenette, and mountain view.',
        price: 4800,
        deposit: 4800,
        capacity: 1,
        status: 'occupied',
      },
    ],
  },
  {
    landlordEmail: 'maria.reyes@haven.demo',
    address: {
      address_line_1: '98 Dapitan St',
      city: 'Sampaloc',
      province: 'Manila',
      latitude: 14.615,
      longitude: 120.993,
    },
    title: 'University Haven Dorm',
    description:
      'Budget-friendly dormitory near UST with bunk-style shared rooms, lockers, and a common study hall. Free WiFi for all boarders.',
    property_type: 'dormitory',
    price: 3800,
    deposit: 3800,
    advance: '1 month',
    min_stay: '1 month',
    house_rules: ['No smoking indoors', 'Quiet hours from 10pm', 'Guests need landlord approval'],
    gender_preference: 'any',
    property_rules: 'Includes water and WiFi. Electricity shared equally among boarders.',
    amenities: ['WiFi', 'Study area', 'Laundry', 'CCTV'],
    rooms: [
      {
        room_number: 'Room 1',
        room_type: 'private',
        title: 'Single Room - Room 1',
        description: 'Budget single room with a bed, desk, and cabinet.',
        price: 3800,
        deposit: 3800,
        capacity: 1,
        status: 'available',
      },
      {
        room_number: 'Room 2',
        room_type: 'private',
        title: 'Single Room - Room 2',
        description: 'Budget single room with a bed, desk, and cabinet.',
        price: 3800,
        deposit: 3800,
        capacity: 1,
        status: 'available',
      },
      {
        room_number: 'Room 3',
        room_type: 'private',
        title: 'Single Room - Room 3',
        description: 'Budget single room with a bed, desk, and cabinet.',
        price: 3800,
        deposit: 3800,
        capacity: 1,
        status: 'available',
      },
      {
        room_number: 'Room 4',
        room_type: 'private',
        title: 'Single Room - Room 4',
        description: 'Budget single room with a bed, desk, and cabinet.',
        price: 3800,
        deposit: 3800,
        capacity: 1,
        status: 'available',
      },
      {
        room_number: 'Room 5',
        room_type: 'private',
        title: 'Single Room - Room 5',
        description: 'Budget single room with a bed, desk, and cabinet.',
        price: 3800,
        deposit: 3800,
        capacity: 1,
        status: 'available',
      },
      {
        room_number: 'Room 6',
        room_type: 'shared',
        title: 'Shared Room (3 persons) - Room 6',
        description: 'Shared room for three with individual beds.',
        price: 1267,
        deposit: 3800,
        capacity: 3,
        status: 'occupied',
      },
      {
        room_number: 'Room 7',
        room_type: 'shared',
        title: 'Shared Room (3 persons) - Room 7',
        description: 'Shared room for three with individual beds.',
        price: 1267,
        deposit: 3800,
        capacity: 3,
        status: 'occupied',
      },
    ],
  },
] as const;

export async function seedSampleListings(db: Database): Promise<void> {
  const landlordIds = new Map<string, number>();

  for (const landlord of DEMO_LANDLORDS) {
    let [existing] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, landlord.email))
      .limit(1);

    if (!existing) {
      [existing] = await db
        .insert(users)
        .values({
          first_name: landlord.first_name,
          last_name: landlord.last_name,
          email: landlord.email,
          password_hash: DEMO_PASSWORD_HASH,
          role: 'landlord',
          is_verified: true,
          email_verified: true,
          account_status: 'active',
        })
        .returning({ id: users.id });
    }

    landlordIds.set(landlord.email, existing.id);

    const [profile] = await db
      .select({ id: landlordProfiles.id })
      .from(landlordProfiles)
      .where(eq(landlordProfiles.user_id, existing.id))
      .limit(1);

    if (!profile) {
      await db.insert(landlordProfiles).values({
        user_id: existing.id,
        ...landlord.profile,
      });
    }
  }

  for (const prop of DEMO_PROPERTIES) {
    const landlordId = landlordIds.get(prop.landlordEmail)!;

    let [addr] = await db
      .select({ id: addresses.id })
      .from(addresses)
      .where(
        and(
          eq(addresses.address_line_1, prop.address.address_line_1),
          eq(addresses.city, prop.address.city)
        )
      )
      .limit(1);

    if (!addr) {
      [addr] = await db.insert(addresses).values(prop.address).returning({ id: addresses.id });
    }

    let [property] = await db
      .select({ id: properties.id })
      .from(properties)
      .where(eq(properties.title, prop.title))
      .limit(1);

    if (!property) {
      [property] = await db
        .insert(properties)
        .values({
          landlord_id: landlordId,
          address_id: addr.id,
          title: prop.title,
          description: prop.description,
          property_type: prop.property_type,
          price: prop.price,
          deposit: prop.deposit,
          advance: prop.advance,
          min_stay: prop.min_stay,
          house_rules: [...prop.house_rules],
          gender_preference: prop.gender_preference,
          property_rules: prop.property_rules,
          status: 'available',
          listing_moderation_status: 'published',
        })
        .returning({ id: properties.id });
    }

    for (const room of prop.rooms) {
      const [existingRoom] = await db
        .select({ id: rooms.id })
        .from(rooms)
        .where(and(eq(rooms.property_id, property.id), eq(rooms.room_number, room.room_number)))
        .limit(1);

      if (!existingRoom) {
        await db.insert(rooms).values({
          property_id: property.id,
          landlord_id: landlordId,
          ...room,
        });
      }
    }

    for (const amenityName of prop.amenities) {
      const [existingAmenity] = await db
        .select({ id: amenities.id })
        .from(amenities)
        .where(and(eq(amenities.property_id, property.id), eq(amenities.amenity_name, amenityName)))
        .limit(1);

      if (!existingAmenity) {
        await db.insert(amenities).values({
          property_id: property.id,
          amenity_name: amenityName,
        });
      }
    }
  }
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is required.');
    process.exit(1);
  }

  const pool = new Pool({ connectionString: url });
  const db = drizzle(pool, { schema }) as unknown as Database;

  try {
    await seedSampleListings(db);
    console.log('Seeded sample listings into Postgres.');
  } finally {
    await pool.end();
  }
}

const isMain = process.argv[1]?.endsWith('seed-pg.ts') || process.argv[1]?.endsWith('seed-pg.mjs');
if (isMain) {
  main().catch(err => {
    console.error(err);
    process.exit(1);
  });
}
