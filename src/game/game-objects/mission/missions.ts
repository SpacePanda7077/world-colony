// The missions, each with the settlements it takes place in, in the order the
// player goes through them. These are placeholders: change them freely
export type Mission = {
    name: string;
    pois: string[]; // names from POI_TYPES
};

export const MISSIONS: Mission[] = [
    { name: "Settling In", pois: ["Living Quarters"] },
    { name: "Call to Arms", pois: ["Living Quarters", "Military Base"] },
    {
        name: "Strange Signal",
        pois: ["Military Base", "Research Lab", "Communication Zone"],
    },
    { name: "Fuel Run", pois: ["Mines", "Supply Depot"] },
    { name: "Lights Out", pois: ["Power Plant", "Workshop"] },
];
