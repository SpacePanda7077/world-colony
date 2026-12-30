// What each kind of settlement is made of. Names are frames in
// public/assets/buildings (the file names from the building pack)

// How big settlements are
export const POI_SIZE = {
    scale: 1.5, // of the building art
    gap: 3, // empty tiles between buildings
    radius: 32, // tiles from the middle of a site to its edge
};

export type PoiType = {
    name: string;
    landmark: string; // stands in the middle plaza
    core: string[]; // always built, close to the middle
    extra: string[]; // picked from at random
    extras: [min: number, max: number];
    props: string[]; // small things dotted along the streets
    walled?: boolean;
    ground: "paved" | "dirt";
};

export const POI_TYPES: PoiType[] = [
    {
        name: "Living Quarters",
        landmark: "park_pavilion_glass_roof",
        core: [
            "medical_bay_building_red",
            "market_hall_glass_roof",
            "space_diner_restaurant_retro",
            "greenhouse_dome_plants_inside",
            "school_building_future_colony",
            "apartment_tower_future_colony",
        ],
        extra: [
            "house_future_colony",
            "house_future_colony",
            "modular_habitat_block_stacked",
            "dome_habitat_round_window",
            "large_dome_habitat_two",
            "two_story_colony_barracks",
        ],
        extras: [9, 13],
        props: ["shop_kiosk", "statue_astronaut_pedestal", "shop_kiosk"],
        ground: "paved",
    },
    {
        name: "Military Base",
        landmark: "military_command_bunker",
        core: [
            "hangar_building_large_open",
            "barracks_block_military",
            "barracks_block_military",
            "vehicle_garage_two_bays",
            "mech_repair_bay",
            "radar_station_rotating_dish",
            "missile_silo_hatch_control",
        ],
        extra: [
            "barracks_block_military",
            "fighter_spaceship_parked_landing",
            "antimatter_storage_bunker",
            "bunker_entrance_into_hill",
        ],
        extras: [3, 5],
        props: [
            "defense_turret_tower",
            "defense_turret_tower",
            "defense_turret_tower",
            "cargo_container_stack_yard",
        ],
        walled: true,
        ground: "paved",
    },
    {
        name: "Communication Zone",
        landmark: "satellite_uplink_station",
        core: [
            "communication_tower_dishes",
            "communication_tower_dishes",
            "radar_station_rotating_dish",
            "control_tower_glass_top",
            "observatory_dome_telescope_slit",
        ],
        extra: [
            "space_station_module_solar",
            "communication_tower_dishes",
            "house_future_colony",
            "dome_habitat_round_window",
        ],
        extras: [4, 6],
        props: ["shield_generator_tower_energy", "shop_kiosk"],
        walled: true,
        ground: "paved",
    },
    {
        name: "Workshop",
        landmark: "robot_factory_building",
        core: [
            "mech_repair_bay",
            "vehicle_garage_two_bays",
            "retro_robot_repair_shop",
            "warehouse_depot_roller_door",
            "garbage_recycling_plant",
        ],
        extra: [
            "personal_spaceship_garage",
            "vehicle_garage_two_bays",
            "warehouse_depot_roller_door",
            "house_future_colony",
        ],
        extras: [3, 6],
        props: ["cargo_container_stack_yard", "shop_kiosk"],
        ground: "paved",
    },
    {
        name: "Supply Depot",
        landmark: "landing_pad_hexagon_platform",
        core: [
            "cargo_freighter_spaceship_parked",
            "space_shuttle_parked_landing",
            "warehouse_depot_roller_door",
            "warehouse_depot_roller_door",
            "fuel_station_for_spaceships",
            "control_tower_glass_top",
            "drone_delivery_hub_building",
        ],
        extra: [
            "landing_pad_hexagon_platform",
            "warehouse_depot_roller_door",
            "cargo_lift_platform",
            "spaceport_terminal_building",
        ],
        extras: [2, 4],
        props: [
            "cargo_container_stack_yard",
            "cargo_container_stack_yard",
            "cargo_container_stack_yard",
            "cargo_container_stack_yard",
        ],
        ground: "paved",
    },
    {
        name: "Mines",
        landmark: "ore_processing_plant_conveyor",
        core: [
            "drill_tower_asteroid",
            "drill_tower_asteroid",
            "drill_tower_asteroid",
            "mining_refinery_pipes_tanks",
            "asteroid_mining_outpost_rock",
            "bunker_entrance_into_hill",
        ],
        extra: [
            "drill_tower_asteroid",
            "mining_refinery_pipes_tanks",
            "warehouse_depot_roller_door",
            "two_story_colony_barracks",
        ],
        extras: [3, 6],
        props: ["cargo_container_stack_yard", "cargo_lift_platform"],
        ground: "dirt",
    },
    {
        name: "Power Plant",
        landmark: "fusion_reactor_building_glowing",
        core: [
            "power_plant_cooling_tower",
            "power_plant_cooling_tower",
            "antimatter_storage_bunker",
            "control_tower_glass_top",
            "water_extraction_tower",
        ],
        extra: [
            "power_plant_cooling_tower",
            "space_station_module_solar",
            "antimatter_storage_bunker",
            "chemical_factory",
        ],
        extras: [3, 5],
        props: ["shield_generator_tower_energy", "water_extraction_tower"],
        walled: true,
        ground: "paved",
    },
    {
        name: "Research Lab",
        landmark: "research_laboratory_building_antennas",
        core: [
            "observatory_dome_telescope_slit",
            "greenhouse_dome_plants_inside",
            "chemical_factory",
            "medical_bay_building_red",
            "satellite_uplink_station",
        ],
        extra: [
            "greenhouse_dome_plants_inside",
            "large_dome_habitat_two",
            "modular_habitat_block_stacked",
            "water_treatment_plant",
        ],
        extras: [3, 6],
        // Alien finds, brought in to be studied
        props: ["alien_obelisk_glowing_runes", "alien_energy_pylon"],
        ground: "paved",
    },
];

// Buildings with an access point. Anything not listed here is scenery.
// Doors face down-left unless marked doorRight
export const BUILDINGS: Record<string, { name: string; doorRight?: boolean }> = {
    antimatter_storage_bunker: { name: "Antimatter Storage" },
    apartment_tower_future_colony: { name: "Apartment Tower" },
    asteroid_mining_outpost_rock: { name: "Mining Outpost" },
    barracks_block_military: { name: "Barracks" },
    bunker_entrance_into_hill: { name: "Bunker" },
    cargo_freighter_spaceship_parked: { name: "Cargo Freighter" },
    cargo_lift_platform: { name: "Cargo Lift" },
    chemical_factory: { name: "Chemical Factory" },
    communication_tower_dishes: { name: "Comms Tower" },
    control_tower_glass_top: { name: "Control Tower" },
    dome_habitat_round_window: { name: "Dome Home", doorRight: true },
    drill_tower_asteroid: { name: "Drill Tower" },
    drone_delivery_hub_building: { name: "Drone Hub" },
    fighter_spaceship_parked_landing: { name: "Fighter Ship" },
    fuel_station_for_spaceships: { name: "Fuel Station" },
    fusion_reactor_building_glowing: { name: "Fusion Reactor" },
    garbage_recycling_plant: { name: "Recycling Plant" },
    greenhouse_dome_plants_inside: { name: "Greenhouse" },
    hangar_building_large_open: { name: "Hangar" },
    house_future_colony: { name: "House", doorRight: true },
    landing_pad_hexagon_platform: { name: "Landing Pad" },
    large_dome_habitat_two: { name: "Dome Habitat" },
    market_hall_glass_roof: { name: "Market Hall" },
    mech_repair_bay: { name: "Mech Repair Bay" },
    medical_bay_building_red: { name: "Medical Bay" },
    military_command_bunker: { name: "Command Bunker" },
    mining_refinery_pipes_tanks: { name: "Refinery" },
    missile_silo_hatch_control: { name: "Missile Control" },
    modular_habitat_block_stacked: { name: "Habitat Block" },
    observatory_dome_telescope_slit: { name: "Observatory" },
    ore_processing_plant_conveyor: { name: "Ore Processing Plant" },
    park_pavilion_glass_roof: { name: "Park Pavilion" },
    personal_spaceship_garage: { name: "Ship Garage", doorRight: true },
    power_plant_cooling_tower: { name: "Cooling Tower" },
    radar_station_rotating_dish: { name: "Radar Station" },
    research_laboratory_building_antennas: { name: "Research Lab" },
    retro_robot_repair_shop: { name: "Robot Repair Shop" },
    robot_factory_building: { name: "Robot Factory" },
    satellite_uplink_station: { name: "Satellite Uplink" },
    school_building_future_colony: { name: "School" },
    shield_generator_tower_energy: { name: "Shield Generator" },
    shop_kiosk: { name: "Shop" },
    space_diner_restaurant_retro: { name: "Space Diner" },
    space_shuttle_parked_landing: { name: "Space Shuttle" },
    space_station_module_solar: { name: "Solar Module" },
    spaceport_terminal_building: { name: "Spaceport Terminal" },
    two_story_colony_barracks: { name: "Colony Barracks", doorRight: true },
    vehicle_garage_two_bays: { name: "Vehicle Garage" },
    warehouse_depot_roller_door: { name: "Warehouse" },
    water_extraction_tower: { name: "Water Tower" },
    water_treatment_plant: { name: "Water Treatment" },
};

export const WALL = {
    segment: "wall_segment_lights",
    tower: "wall_corner_tower",
    gate: "security_gate_checkpoint_barrier",
};
