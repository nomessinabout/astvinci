# Serve the static site with the official lightweight Nginx image.
FROM nginx:alpine

# Install the site-specific static-file and interaction-log configuration.
COPY nginx.conf /etc/nginx/nginx.conf

# Publish HTML, scripts, movement assets, and datasets under Nginx's document root.
COPY . /usr/share/nginx/html/

# Document the HTTP port used by the container.
EXPOSE 80

# Keep Nginx in the foreground so it remains the container's main process.
CMD ["nginx", "-g", "daemon off;"]