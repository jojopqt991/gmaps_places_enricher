class GMapsPlacesEnricher {
    constructor() {
        this.uploadedFiles = [];
        this.parsedData = [];
        this.enrichedData = [];
        this.initializeEventListeners();
    }

    initializeEventListeners() {
        const dropZone = document.getElementById('dropZone');
        const fileInput = document.getElementById('fileInput');
        const processBtn = document.getElementById('processBtn');
        const downloadBtn = document.getElementById('downloadBtn');

        dropZone.addEventListener('click', () => fileInput.click());
        dropZone.addEventListener('dragover', this.handleDragOver.bind(this));
        dropZone.addEventListener('drop', this.handleDrop.bind(this));
        fileInput.addEventListener('change', this.handleFileSelect.bind(this));
        processBtn.addEventListener('click', this.processFiles.bind(this));
        downloadBtn.addEventListener('click', this.downloadResults.bind(this));

        document.getElementById('apiKey').addEventListener('input', this.validateInputs.bind(this));
    }

    handleDragOver(e) {
        e.preventDefault();
        e.currentTarget.classList.add('dragover');
    }

    handleDrop(e) {
        e.preventDefault();
        e.currentTarget.classList.remove('dragover');
        const files = Array.from(e.dataTransfer.files).filter(file => file.name.endsWith('.csv'));
        this.addFiles(files);
    }

    handleFileSelect(e) {
        const files = Array.from(e.target.files);
        this.addFiles(files);
    }

    addFiles(files) {
        files.forEach(file => {
            if (!this.uploadedFiles.find(f => f.name === file.name)) {
                this.uploadedFiles.push(file);
            }
        });
        this.updateFileList();
        this.validateInputs();
    }

    removeFile(index) {
        this.uploadedFiles.splice(index, 1);
        this.updateFileList();
        this.validateInputs();
    }

    updateFileList() {
        const fileList = document.getElementById('fileList');
        fileList.innerHTML = '';

        if (this.uploadedFiles.length === 0) {
            return;
        }

        const title = document.createElement('h4');
        title.textContent = 'Uploaded Files:';
        fileList.appendChild(title);

        this.uploadedFiles.forEach((file, index) => {
            const fileItem = document.createElement('div');
            fileItem.className = 'file-item';
            fileItem.innerHTML = `
                <span>${file.name} (${this.formatFileSize(file.size)})</span>
                <button class="remove-btn" onclick="app.removeFile(${index})">Remove</button>
            `;
            fileList.appendChild(fileItem);
        });
    }

    formatFileSize(bytes) {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const sizes = ['Bytes', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    }

    validateInputs() {
        const apiKey = document.getElementById('apiKey').value.trim();
        const hasFiles = this.uploadedFiles.length > 0;
        document.getElementById('processBtn').disabled = !(apiKey && hasFiles);
    }

    async processFiles() {
        try {
            this.showProgress(true);
            this.updateProgress(0, 'Reading CSV files...');

            await this.parseCSVFiles();
            this.updateProgress(30, 'Aggregating data...');

            this.aggregateData();
            this.updateProgress(50, 'Enriching with Google Places API...');

            await this.enrichWithPlacesAPI();
            this.updateProgress(100, 'Complete!');

            this.displayResults();
            this.showProgress(false);

        } catch (error) {
            this.showError(error.message);
            this.showProgress(false);
        }
    }

    async parseCSVFiles() {
        this.parsedData = [];

        for (const file of this.uploadedFiles) {
            const text = await this.readFileAsText(file);
            const rows = this.parseCSV(text);

            rows.forEach(row => {
                if (row.url && row.url.trim()) {
                    this.parsedData.push({
                        title: row.title || '',
                        note: row.note || '',
                        url: row.url.trim(),
                        tag: row.tag || '',
                        comment: row.comment || '',
                        source_file: file.name
                    });
                }
            });
        }

        if (this.parsedData.length === 0) {
            throw new Error('No valid URL entries found in the uploaded CSV files');
        }
    }

    readFileAsText(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = e => resolve(e.target.result);
            reader.onerror = e => reject(new Error('Failed to read file'));
            reader.readAsText(file);
        });
    }

    parseCSV(text) {
        const lines = text.split('\n').filter(line => line.trim());
        if (lines.length === 0) return [];

        const headers = this.parseCSVLine(lines[0]).map(h => h.toLowerCase().trim());
        const rows = [];

        for (let i = 1; i < lines.length; i++) {
            const values = this.parseCSVLine(lines[i]);
            if (values.length > 0) {
                const row = {};
                headers.forEach((header, index) => {
                    row[header] = values[index] || '';
                });
                rows.push(row);
            }
        }

        return rows;
    }

    parseCSVLine(line) {
        const result = [];
        let current = '';
        let inQuotes = false;

        for (let i = 0; i < line.length; i++) {
            const char = line[i];
            const nextChar = line[i + 1];

            if (char === '"') {
                if (inQuotes && nextChar === '"') {
                    current += '"';
                    i++;
                } else {
                    inQuotes = !inQuotes;
                }
            } else if (char === ',' && !inQuotes) {
                result.push(current.trim());
                current = '';
            } else {
                current += char;
            }
        }

        result.push(current.trim());
        return result;
    }

    aggregateData() {
        const urlMap = new Map();

        this.parsedData.forEach(item => {
            const url = item.url;
            if (urlMap.has(url)) {
                const existing = urlMap.get(url);
                existing.sources.push(item.source_file);
                if (item.title && !existing.title) existing.title = item.title;
                if (item.note && !existing.note) existing.note = item.note;
                if (item.tag && !existing.tag) existing.tag = item.tag;
                if (item.comment && !existing.comment) existing.comment = item.comment;
            } else {
                urlMap.set(url, {
                    ...item,
                    sources: [item.source_file]
                });
            }
        });

        this.parsedData = Array.from(urlMap.values());
    }

    async enrichWithPlacesAPI() {
        const apiKey = document.getElementById('apiKey').value.trim();
        this.enrichedData = [];

        for (let i = 0; i < this.parsedData.length; i++) {
            const item = this.parsedData[i];
            this.updateProgress(50 + (i / this.parsedData.length) * 40,
                `Processing ${i + 1}/${this.parsedData.length}: ${item.title || 'Untitled'}`);

            try {
                const locationData = this.extractLocationData(item.url);
                let placeDetails = null;
                let finalPlaceId = null;
                let method = 'location_search';

                // Skip CID conversion for now - use location-aware search directly
                if (locationData.placeName || item.title) {
                    const searchQuery = locationData.placeName || item.title.trim();
                    console.log(`Searching for: "${searchQuery}"`);

                    placeDetails = await this.searchByLocationAndName(searchQuery, locationData.coordinates, apiKey);
                    finalPlaceId = placeDetails?.place_id || null;
                } else {
                    throw new Error('Could not extract place name from URL or CSV title');
                }

                // Debug: Check what's in placeDetails before storing
                console.log('=== STORING ENRICHED DATA ===');
                console.log('Place details being stored:', placeDetails);
                console.log('Cuisine type in place details:', placeDetails?.cuisineType);

                this.enrichedData.push({
                    ...item,
                    place_id: finalPlaceId,
                    enriched_data: placeDetails,
                    method: method,
                    status: 'success'
                });
            } catch (error) {
                this.enrichedData.push({
                    ...item,
                    place_id: null,
                    enriched_data: null,
                    status: 'error',
                    error: error.message
                });
            }

            await this.delay(100);
        }
    }

    extractLocationData(url) {
        // Extract both coordinates and CID from Google Maps URLs

        // Extract place name from URL
        let placeName = null;
        const nameMatch = url.match(/\/place\/([^\/\@]+)/);
        if (nameMatch) {
            placeName = decodeURIComponent(nameMatch[1].replace(/\+/g, ' '));
        }

        // Extract coordinates from 0x format: 0x{lat_hex}:0x{lng_hex}
        const coordMatch = url.match(/0x([a-fA-F0-9]+):0x([a-fA-F0-9]+)/);
        let coordinates = null;
        let cid = null;

        if (coordMatch) {
            const latHex = coordMatch[1];
            const lngHex = coordMatch[2];

            // Convert hex to signed 64-bit integers, then to coordinates
            try {
                const latInt = parseInt(latHex, 16);
                const lngInt = parseInt(lngHex, 16);

                // Convert to actual coordinates (this is an approximation)
                // Google uses a proprietary encoding, but we can try to decode
                const lat = this.decodeCoordinate(latInt);
                const lng = this.decodeCoordinate(lngInt);

                if (lat && lng && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
                    coordinates = { lat, lng };
                }

                // The second hex value is also the CID
                cid = lngInt.toString();
            } catch (error) {
                console.warn('Failed to decode coordinates:', error);
            }
        }

        return {
            placeName,
            coordinates,
            cid: cid ? `CID:${cid}` : null,
            originalUrl: url
        };
    }

    decodeCoordinate(hexInt) {
        // Attempt to decode Google's coordinate encoding
        // This is approximate - Google's actual encoding is proprietary
        try {
            // Convert to signed integer
            const signed = hexInt > 0x7FFFFFFFFFFFFFFF ? hexInt - 0x10000000000000000 : hexInt;
            // Scale down (approximate)
            return signed / 1000000000000000;
        } catch {
            return null;
        }
    }

    extractPlaceId(url) {
        const locationData = this.extractLocationData(url);
        return locationData.cid;
    }

    async getPlaceDetails(placeId, apiKey) {
        const fields = [
            'place_id', 'name', 'formatted_address', 'types',
            'business_status', 'url', 'international_phone_number',
            'website', 'rating', 'price_level', 'address_components'
        ].join(',');

        const url = `/api/place/details?place_id=${encodeURIComponent(placeId)}&fields=${fields}&key=${apiKey}`;

        const response = await fetch(url);
        const data = await response.json();

        if (data.status === 'OK') {
            const result = data.result;
            // Map legacy API fields to expected format
            const enrichedResult = {
                place_id: result.place_id,
                displayName: { text: result.name },
                formattedAddress: result.formatted_address,
                types: result.types,
                primaryType: result.types?.[0], // First type as primary
                businessStatus: result.business_status,
                googleMapsUri: result.url,
                internationalPhoneNumber: result.international_phone_number,
                websiteUri: result.website,
                rating: result.rating,
                priceLevel: result.price_level,
                parsedAddress: this.parseAddressComponents(result.address_components),
                // Include original result for debugging
                _originalResult: result
            };
            enrichedResult.cuisineType = this.extractCuisineType(enrichedResult);
            return enrichedResult;
        } else {
            throw new Error(`Places API error: ${data.status} - ${data.error_message || 'Unknown error'}`);
        }
    }

    async searchByText(query, apiKey) {
        const url = `/api/place/textsearch?query=${encodeURIComponent(query)}&key=${apiKey}`;

        const response = await fetch(url);
        const data = await response.json();

        if (data.status === 'OK' && data.results && data.results.length > 0) {
            const place = data.results[0]; // Take the first result
            const enrichedResult = {
                ...place,
                parsedAddress: this.parseAddressComponents(place.address_components)
            };
            return enrichedResult;
        } else if (data.status === 'ZERO_RESULTS') {
            throw new Error(`No places found for query: "${query}"`);
        } else {
            throw new Error(`Text Search API error: ${data.status} - ${data.error_message || 'Unknown error'}`);
        }
    }

    async searchByLocationAndName(query, coordinates, apiKey) {
        let url;

        if (coordinates && coordinates.lat && coordinates.lng) {
            // Use location-biased text search
            const location = `${coordinates.lat},${coordinates.lng}`;
            const radius = 1000; // 1km radius
            url = `/api/place/textsearch?query=${encodeURIComponent(query)}&location=${location}&radius=${radius}&key=${apiKey}`;
            console.log(`Using location-biased search for "${query}" near ${location}`);
        } else {
            // Fallback to regular text search
            url = `/api/place/textsearch?query=${encodeURIComponent(query)}&key=${apiKey}`;
            console.log(`Using regular text search for "${query}" (no coordinates available)`);
        }

        const response = await fetch(url);
        const data = await response.json();

        if (data.status === 'OK' && data.results && data.results.length > 0) {
            const place = data.results[0]; // Take the first result

            // Get detailed info using the place_id from text search
            if (place.place_id) {
                console.log(`Found place via text search, getting details for place_id: ${place.place_id}`);
                try {
                    return await this.getPlaceDetails(place.place_id, apiKey);
                } catch (detailError) {
                    console.warn('Failed to get place details, using text search data:', detailError.message);
                    // Fallback to text search data with field mapping
                    const fallbackData = {
                        place_id: place.place_id,
                        displayName: { text: place.name },
                        formattedAddress: place.formatted_address,
                        types: place.types,
                        rating: place.rating,
                        priceLevel: place.price_level,
                        businessStatus: place.business_status,
                        parsedAddress: this.parseAddressComponents(place.address_components || [])
                    };
                    fallbackData.cuisineType = this.extractCuisineType(fallbackData);
                    return fallbackData;
                }
            } else {
                // Map text search fields to expected format
                const mappedData = {
                    place_id: place.place_id,
                    displayName: { text: place.name },
                    formattedAddress: place.formatted_address,
                    types: place.types,
                    rating: place.rating,
                    priceLevel: place.price_level,
                    businessStatus: place.business_status,
                    parsedAddress: this.parseAddressComponents(place.address_components || [])
                };
                mappedData.cuisineType = this.extractCuisineType(mappedData);
                return mappedData;
            }
        } else if (data.status === 'ZERO_RESULTS') {
            throw new Error(`No places found for query: "${query}"`);
        } else {
            throw new Error(`Location Search API error: ${data.status} - ${data.error_message || 'Unknown error'}`);
        }
    }

    extractCuisineType(placeData) {
        const cuisineTypes = [];

        console.log('=== CUISINE EXTRACTION DEBUG ===');
        console.log('Name:', placeData.displayName?.text);
        console.log('Types:', placeData.types);
        console.log('Primary Type:', placeData.primaryType);

        // 1. Extract from primaryType (e.g., "chinese_restaurant", "pizza_restaurant")
        if (placeData.primaryType) {
            const cuisineFromPrimary = this.extractCuisineFromType(placeData.primaryType);
            if (cuisineFromPrimary) cuisineTypes.push(cuisineFromPrimary);
        }

        // 2. Extract from types array
        if (placeData.types && Array.isArray(placeData.types)) {
            placeData.types.forEach(type => {
                const cuisineFromType = this.extractCuisineFromType(type);
                if (cuisineFromType && !cuisineTypes.includes(cuisineFromType)) {
                    cuisineTypes.push(cuisineFromType);
                }
            });
        }

        // 3. Extract from display name (e.g., "Italian Restaurant", "Sushi Bar")
        if (placeData.displayName?.text) {
            const cuisineFromName = this.extractCuisineFromName(placeData.displayName.text);
            if (cuisineFromName && !cuisineTypes.includes(cuisineFromName)) {
                cuisineTypes.push(cuisineFromName);
            }
        }

        // 4. If we have "restaurant" in types but no specific cuisine, try harder name analysis
        if (cuisineTypes.length === 0 && placeData.types?.includes('restaurant') && placeData.displayName?.text) {
            const aggressiveCuisine = this.extractCuisineAggressively(placeData.displayName.text);
            if (aggressiveCuisine) cuisineTypes.push(aggressiveCuisine);
        }

        const result = cuisineTypes.length > 0 ? cuisineTypes.join(', ') : 'Unknown';
        console.log('Cuisine result:', result);
        return result;
    }

    extractCuisineFromType(type) {
        const cuisineMapping = {
            // Major International Cuisines
            'chinese_restaurant': 'Chinese',
            'italian_restaurant': 'Italian',
            'indian_restaurant': 'Indian',
            'japanese_restaurant': 'Japanese',
            'korean_restaurant': 'Korean',
            'thai_restaurant': 'Thai',
            'vietnamese_restaurant': 'Vietnamese',
            'mexican_restaurant': 'Mexican',
            'french_restaurant': 'French',
            'greek_restaurant': 'Greek',
            'spanish_restaurant': 'Spanish',
            'turkish_restaurant': 'Turkish',
            'lebanese_restaurant': 'Lebanese',
            'moroccan_restaurant': 'Moroccan',
            'ethiopian_restaurant': 'Ethiopian',
            'brazilian_restaurant': 'Brazilian',
            'peruvian_restaurant': 'Peruvian',
            'argentinian_restaurant': 'Argentinian',
            'german_restaurant': 'German',
            'russian_restaurant': 'Russian',
            'polish_restaurant': 'Polish',

            // Regional & Specific Cuisines
            'mediterranean_restaurant': 'Mediterranean',
            'middle_eastern_restaurant': 'Middle Eastern',
            'latin_american_restaurant': 'Latin American',
            'caribbean_restaurant': 'Caribbean',
            'african_restaurant': 'African',
            'asian_restaurant': 'Asian',
            'european_restaurant': 'European',

            // American & Western
            'american_restaurant': 'American',
            'southern_restaurant': 'Southern',
            'cajun_restaurant': 'Cajun',
            'tex_mex_restaurant': 'Tex-Mex',
            'british_restaurant': 'British',
            'irish_restaurant': 'Irish',

            // Specific Food Types
            'pizza_restaurant': 'Pizza',
            'sushi_restaurant': 'Sushi',
            'ramen_restaurant': 'Ramen',
            'seafood_restaurant': 'Seafood',
            'steakhouse': 'Steakhouse',
            'barbecue_restaurant': 'BBQ',
            'hamburger_restaurant': 'Burgers',
            'sandwich_shop': 'Sandwiches',
            'taco_restaurant': 'Tacos',
            'noodle_restaurant': 'Noodles',
            'soup_restaurant': 'Soup',

            // Fast Food & Casual
            'fast_food_restaurant': 'Fast Food',
            'fast_casual_restaurant': 'Fast Casual',
            'food_truck': 'Food Truck',

            // Dining Styles
            'fine_dining_restaurant': 'Fine Dining',
            'buffet_restaurant': 'Buffet',
            'family_restaurant': 'Family Restaurant',

            // Breakfast & Cafe
            'breakfast_restaurant': 'Breakfast',
            'brunch_restaurant': 'Brunch',
            'cafe': 'Cafe',
            'coffee_shop': 'Coffee Shop',
            'bakery': 'Bakery',
            'ice_cream_shop': 'Ice Cream',
            'dessert_shop': 'Desserts',

            // Additional Google API types
            'meal_takeaway': 'Takeaway',
            'meal_delivery': 'Delivery',
            'food': 'Restaurant',
            'establishment': null, // Skip generic types
            'point_of_interest': null,
            'store': null
        };

        return cuisineMapping[type] || null;
    }

    extractCuisineFromName(name) {
        const cuisineKeywords = {
            // Asian Cuisines
            'sushi': 'Sushi',
            'ramen': 'Ramen',
            'chinese': 'Chinese',
            'dim sum': 'Chinese',
            'szechuan': 'Chinese',
            'cantonese': 'Chinese',
            'mandarin': 'Chinese',
            'japanese': 'Japanese',
            'korean': 'Korean',
            'kimchi': 'Korean',
            'thai': 'Thai',
            'pad thai': 'Thai',
            'vietnamese': 'Vietnamese',
            'pho': 'Vietnamese',
            'indian': 'Indian',
            'curry': 'Indian',
            'tandoor': 'Indian',
            'biryani': 'Indian',
            'tikka': 'Indian',
            'masala': 'Indian',

            // European Cuisines
            'italian': 'Italian',
            'pizza': 'Pizza',
            'pizzeria': 'Pizza',
            'trattoria': 'Italian',
            'osteria': 'Italian',
            'ristorante': 'Italian',
            'pasta': 'Italian',
            'french': 'French',
            'brasserie': 'French',
            'bistro': 'French',
            'crepe': 'French',
            'greek': 'Greek',
            'gyro': 'Greek',
            'souvlaki': 'Greek',
            'spanish': 'Spanish',
            'tapas': 'Spanish',
            'paella': 'Spanish',
            'german': 'German',
            'schnitzel': 'German',
            'british': 'British',
            'english': 'British',
            'irish': 'Irish',
            'turkish': 'Turkish',
            'kebab': 'Turkish',

            // Latin American & Mexican
            'mexican': 'Mexican',
            'mexico': 'Mexican',
            'cdmx': 'Mexican', // Mexico City
            'taco': 'Tacos',
            'tacos': 'Tacos',
            'burrito': 'Mexican',
            'quesadilla': 'Mexican',
            'enchilada': 'Mexican',
            'nachos': 'Mexican',
            'tex-mex': 'Tex-Mex',
            'latin': 'Latin American',
            'brazilian': 'Brazilian',
            'peruvian': 'Peruvian',
            'ceviche': 'Peruvian',
            'argentinian': 'Argentinian',
            'colombian': 'Colombian',
            'cuban': 'Cuban',

            // Middle Eastern & Mediterranean
            'mediterranean': 'Mediterranean',
            'middle eastern': 'Middle Eastern',
            'lebanese': 'Lebanese',
            'moroccan': 'Moroccan',
            'ethiopian': 'Ethiopian',
            'persian': 'Persian',
            'falafel': 'Middle Eastern',
            'hummus': 'Middle Eastern',
            'shawarma': 'Middle Eastern',

            // American & BBQ
            'american': 'American',
            'barbecue': 'BBQ',
            'bbq': 'BBQ',
            'steakhouse': 'Steakhouse',
            'steak': 'Steakhouse',
            'burger': 'Burgers',
            'burgers': 'Burgers',
            'southern': 'Southern',
            'cajun': 'Cajun',
            'creole': 'Cajun',

            // Seafood & Specialty
            'seafood': 'Seafood',
            'fish': 'Seafood',
            'oyster': 'Seafood',
            'crab': 'Seafood',
            'lobster': 'Seafood',

            // Fast Food & Casual
            'sandwich': 'Sandwiches',
            'sandwiches': 'Sandwiches',
            'deli': 'Deli',
            'sub': 'Sandwiches',
            'hoagie': 'Sandwiches',
            'bagel': 'Bagels',
            'wrap': 'Wraps',

            // Breakfast & Cafe
            'cafe': 'Cafe',
            'coffee': 'Coffee',
            'bakery': 'Bakery',
            'breakfast': 'Breakfast',
            'brunch': 'Brunch',
            'pancake': 'Breakfast',
            'waffle': 'Breakfast',
            'donut': 'Donuts',
            'muffin': 'Bakery',

            // Desserts & Sweets
            'ice cream': 'Ice Cream',
            'gelato': 'Ice Cream',
            'frozen yogurt': 'Frozen Yogurt',
            'dessert': 'Desserts',
            'cupcake': 'Desserts',
            'pastry': 'Pastry',

            // Drinks & Bars
            'bar': 'Bar',
            'pub': 'Pub',
            'brewery': 'Brewery',
            'wine': 'Wine Bar',
            'cocktail': 'Cocktail Bar',

            // Noodles & Soup
            'noodle': 'Noodles',
            'noodles': 'Noodles',
            'soup': 'Soup',
            'pho': 'Vietnamese',
            'udon': 'Japanese',

            // Other Specialties
            'vegetarian': 'Vegetarian',
            'vegan': 'Vegan',
            'halal': 'Halal',
            'kosher': 'Kosher',
            'organic': 'Organic',
            'farm': 'Farm-to-Table'
        };

        const nameLower = name.toLowerCase();
        for (const [keyword, cuisine] of Object.entries(cuisineKeywords)) {
            if (nameLower.includes(keyword)) {
                return cuisine;
            }
        }
        return null;
    }

    extractCuisineFromText(text) {
        // Simple extraction from editorial summary
        return this.extractCuisineFromName(text);
    }

    extractCuisineAggressively(name) {
        // More aggressive pattern matching for edge cases
        const aggressivePatterns = {
            'pub': 'British Pub',
            'bar': 'Bar',
            'grill': 'Grill',
            'kitchen': 'Restaurant',
            'eatery': 'Restaurant',
            'house': 'Restaurant',
            'room': 'Restaurant',
            'co.': 'Restaurant',
            'company': 'Restaurant'
        };

        const nameLower = name.toLowerCase();
        for (const [pattern, cuisine] of Object.entries(aggressivePatterns)) {
            if (nameLower.includes(pattern)) {
                return cuisine;
            }
        }

        // If nothing else, check if it has "restaurant" or "food" indicators
        if (nameLower.includes('food') || nameLower.includes('kitchen') || nameLower.includes('dining')) {
            return 'Restaurant';
        }

        return null;
    }

    parseAddressComponents(addressComponents) {
        if (!addressComponents) return {};

        const parsed = {};
        const targetTypes = [
            'postal_code', 'country'
        ];

        addressComponents.forEach(component => {
            if (component.types) {
                component.types.forEach(type => {
                    if (targetTypes.includes(type)) {
                        parsed[type] = {
                            longText: component.long_name || component.longText,
                            shortText: component.short_name || component.shortText
                        };
                    }
                });
            }
        });

        return parsed;
    }

    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    showProgress(show) {
        const container = document.getElementById('progressContainer');
        if (show) {
            container.classList.remove('hidden');
        } else {
            container.classList.add('hidden');
        }
    }

    updateProgress(percent, text) {
        document.getElementById('progressBar').style.width = percent + '%';
        document.getElementById('progressText').textContent = text;
    }

    displayResults() {
        const resultsDiv = document.getElementById('results');
        resultsDiv.innerHTML = '';

        if (this.enrichedData.length === 0) {
            resultsDiv.innerHTML = '<p>No results to display.</p>';
            return;
        }

        const summary = document.createElement('div');
        summary.className = 'success';
        const successful = this.enrichedData.filter(item => item.status === 'success').length;
        summary.innerHTML = `
            <h3>Processing Complete</h3>
            <p>Successfully enriched ${successful} out of ${this.enrichedData.length} places</p>
        `;
        resultsDiv.appendChild(summary);

        this.enrichedData.forEach((item, index) => {
            const resultItem = document.createElement('div');
            resultItem.className = 'result-item';

            let content = `
                <h4>${item.title || 'Untitled'}</h4>
                <p><strong>Original URL:</strong> ${item.url}</p>
                <p><strong>Status:</strong> ${item.status}</p>
            `;

            if (item.enriched_data) {
                const place = item.enriched_data;
                const parsed = place.parsedAddress || {};

                content += `
                    <p><strong>Name:</strong> ${place.displayName?.text || 'N/A'}</p>
                    <p><strong>Cuisine Type:</strong> ${place.cuisineType || 'Unknown'}</p>
                    <p><strong>Address:</strong> ${place.formattedAddress || 'N/A'}</p>
                    <p><strong>Phone:</strong> ${place.internationalPhoneNumber || 'N/A'}</p>
                    <p><strong>Website:</strong> ${place.websiteUri ? `<a href="${place.websiteUri}" target="_blank">${place.websiteUri}</a>` : 'N/A'}</p>
                    <p><strong>Google Maps:</strong> ${place.googleMapsUri ? `<a href="${place.googleMapsUri}" target="_blank">Open in Maps</a>` : 'N/A'}</p>
                    <p><strong>Rating:</strong> ${place.rating || 'N/A'}</p>
                    <p><strong>Price Level:</strong> ${place.priceLevel || 'N/A'}</p>
                    <p><strong>Business Status:</strong> ${place.businessStatus || 'N/A'}</p>
                    <p><strong>Primary Type:</strong> ${place.primaryType || 'N/A'}</p>
                    <p><strong>Types:</strong> ${place.types ? place.types.join(', ') : 'N/A'}</p>
                `;

                // Address components (postal code and country only)
                const addressDetails = [];
                if (parsed.postal_code?.longText) addressDetails.push(`Postal Code: ${parsed.postal_code.longText}`);
                if (parsed.country?.longText) addressDetails.push(`Country: ${parsed.country.longText}`);

                if (addressDetails.length > 0) {
                    content += `<p><strong>Location Details:</strong> ${addressDetails.join(', ')}</p>`;
                }
            } else if (item.error) {
                content += `<p class="error"><strong>Error:</strong> ${item.error}</p>`;
            }

            resultItem.innerHTML = content;
            resultsDiv.appendChild(resultItem);
        });

        document.getElementById('downloadBtn').classList.remove('hidden');
    }

    downloadResults() {
        const csvContent = this.generateCSV();
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        const url = URL.createObjectURL(blob);
        link.setAttribute('href', url);
        link.setAttribute('download', 'enriched_places_data.csv');
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }

    generateCSV() {
        const headers = [
            'original_title', 'original_note', 'original_url', 'original_tag', 'original_comment',
            'place_id', 'display_name', 'cuisine_type', 'formatted_address', 'types', 'primary_type',
            'business_status', 'google_maps_uri', 'international_phone_number', 'website_uri',
            'rating', 'price_level', 'postal_code', 'country', 'status', 'error'
        ];

        let csv = headers.join(',') + '\n';

        this.enrichedData.forEach(item => {
            const enriched = item.enriched_data;
            const parsed = enriched?.parsedAddress || {};

            // Debug: Check what's in the enriched data
            console.log('=== CSV GENERATION DEBUG ===');
            console.log('Item title:', item.title);
            console.log('Enriched data:', enriched);
            console.log('Cuisine type in enriched:', enriched?.cuisineType);

            const row = [
                this.csvEscape(item.title),
                this.csvEscape(item.note),
                this.csvEscape(item.url),
                this.csvEscape(item.tag),
                this.csvEscape(item.comment),
                this.csvEscape(item.place_id),
                this.csvEscape(enriched?.displayName?.text),
                this.csvEscape(enriched?.cuisineType),
                this.csvEscape(enriched?.formattedAddress),
                this.csvEscape(enriched?.types?.join('; ')),
                this.csvEscape(enriched?.primaryType),
                this.csvEscape(enriched?.businessStatus),
                this.csvEscape(enriched?.googleMapsUri),
                this.csvEscape(enriched?.internationalPhoneNumber),
                this.csvEscape(enriched?.websiteUri),
                this.csvEscape(enriched?.rating),
                this.csvEscape(enriched?.priceLevel),
                this.csvEscape(parsed.postal_code?.longText),
                this.csvEscape(parsed.country?.longText),
                this.csvEscape(item.status),
                this.csvEscape(item.error)
            ];
            csv += row.join(',') + '\n';
        });

        return csv;
    }

    formatOpeningHours(openingHours) {
        if (!openingHours || !openingHours.weekdayDescriptions) return '';
        return openingHours.weekdayDescriptions.join('; ');
    }

    csvEscape(value) {
        if (value === null || value === undefined) return '';
        const str = String(value);
        if (str.includes(',') || str.includes('"') || str.includes('\n')) {
            return '"' + str.replace(/"/g, '""') + '"';
        }
        return str;
    }

    showError(message) {
        const resultsDiv = document.getElementById('results');
        resultsDiv.innerHTML = `<div class="error">Error: ${message}</div>`;
    }
}

const app = new GMapsPlacesEnricher();