# Use the official Nginx image as the base
FROM nginx:alpine

# Copy the static files to the Nginx html directory
COPY index.html /usr/share/nginx/html/
COPY csv_sonifier.html /usr/share/nginx/html/
COPY audio.js /usr/share/nginx/html/
COPY library.html /usr/share/nginx/html/
COPY interpolation.html /usr/share/nginx/html/

# Expose port 80 to the outside world
EXPOSE 80

# The default command to run when the container starts is already set to start Nginx
