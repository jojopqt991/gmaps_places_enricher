const express = require('express');
const cors = require('cors');
const fetch = require('node-fetch');
const path = require('path');

const app = express();
const PORT = 3000;

app.use(cors());
app.use(express.json());
app.use(express.static('.'));

// Text Search endpoint
app.get('/api/place/textsearch', async (req, res) => {
    try {
        const { query, key, location, radius } = req.query;

        let url = `https://maps.googleapis.com/maps/api/place/textsearch/json?query=${encodeURIComponent(query)}&key=${key}`;

        // Add location bias if provided
        if (location) {
            url += `&location=${encodeURIComponent(location)}`;
        }
        if (radius) {
            url += `&radius=${radius}`;
        }

        console.log(`Text search URL: ${url}`);

        const response = await fetch(url);
        const data = await response.json();

        res.json(data);
    } catch (error) {
        console.error('Error fetching text search:', error);
        res.status(500).json({ error: 'Failed to fetch text search results' });
    }
});

// Place Details endpoint
app.get('/api/place/details', async (req, res) => {
    try {
        const { place_id, fields, key } = req.query;

        let url;
        let finalPlaceId = place_id;

        // Handle CID conversion
        if (place_id.startsWith('CID:')) {
            const cid = place_id.substring(4);
            console.log(`Converting CID ${cid} to place_id`);

            // Use Google's undocumented CID API to get the real place_id
            url = `https://maps.googleapis.com/maps/api/place/details/json?cid=${cid}&fields=place_id&key=${key}`;

            const cidResponse = await fetch(url);
            const cidData = await cidResponse.json();

            if (cidData.status === 'OK' && cidData.result && cidData.result.place_id) {
                finalPlaceId = cidData.result.place_id;
                console.log(`Converted CID ${cid} to place_id: ${finalPlaceId}`);
            } else {
                console.error(`CID conversion failed for ${cid}:`, cidData);
                return res.json({
                    status: 'INVALID_REQUEST',
                    error_message: `Failed to convert CID ${cid} to place_id`,
                    original_cid: cid
                });
            }
        }

        // Now get the full place details with the converted place_id
        url = `https://maps.googleapis.com/maps/api/place/details/json?place_id=${encodeURIComponent(finalPlaceId)}&fields=${fields}&key=${key}`;

        const response = await fetch(url);
        const data = await response.json();

        res.json(data);
    } catch (error) {
        console.error('Error fetching place details:', error);
        res.status(500).json({ error: 'Failed to fetch place details' });
    }
});

app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
});